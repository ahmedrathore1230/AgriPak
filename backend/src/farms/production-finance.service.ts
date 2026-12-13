
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Identity } from '../auth/identity.js';
import { ApplicationDatabase } from '../database/database.module.js';
import { FarmAccess } from './farm-access.js';
import type { Permission } from './farm-access.js';
import type { BudgetAction, BudgetInput, FinanceFilter, HarvestInput, LoanInput, PaymentInput, SaleInput, TransactionInput } from './production-finance.dto.js';
import { financeSnapshot, fieldResources, loanBook } from './finance-queries.js';

const factor:Record<string,number> = {kg:1,tonne:1000,maund:40};
const kilograms = (quantity:number,unit:string) => Math.round(quantity * factor[unit] * 10000)/10000;
const today = () => new Date().toISOString().slice(0,10);
const cents = (value:number) => Math.round(value*100);
function required(value:string) {
  if (!value.trim()) throw new BadRequestException('Complete all required text fields.');
  return value.trim();
}

@Injectable()
export class ProductionFinanceService {
  constructor(private readonly database:ApplicationDatabase,private readonly access:FarmAccess) {}

  private run<T>(user:Identity,farm:string,permission:Permission,work:(db:EntityManager)=>Promise<T>) {
    return this.database.run(async db=>{
      await this.access.require(db,farm,user.id,permission);
      return work(db);
    });
  }

  harvests(user:Identity,farm:string) {
    return this.database.run(async db=>{
      const role = await this.access.require(db,farm,user.id,'readFields');
      const fields=await this.access.fieldScope(db,farm,user.id,role);
      return db.query(`SELECT h.id,h.code,h.cycle_id AS "cycleId",c.field_id AS "fieldId",f.name AS field,ct.name AS crop,
        h.harvested_on::text AS date,h.unit,h.quantity_kg::float8 AS kg,h.loss_kg::float8 AS "lossKg",h.storage,h.quality_grade AS quality,h.notes,
        coalesce(h.acres,f.area_ha*2.4710538147)::float8 AS acres,
        ((h.quantity_kg-h.loss_kg)/coalesce(h.acres,f.area_ha*2.4710538147))::float8 AS yield,
        coalesce(s.sold,0)::float8 AS sold,CASE WHEN $2 THEN coalesce(s.rows,'[]') END AS sales
        FROM agripak.harvest_records h
        JOIN agripak.crop_cycles c ON (c.farm_id,c.id)=(h.farm_id,h.cycle_id)
        JOIN agripak.fields f ON (f.farm_id,f.id)=(c.farm_id,c.field_id)
        JOIN agripak.crop_types ct ON ct.id=c.crop_type_id
        CROSS JOIN LATERAL (SELECT sum(quantity_kg) AS sold,jsonb_agg(jsonb_build_object(
          'id',id,'buyer',buyer,'date',sold_on,'kg',quantity_kg,'unit',unit,'price',unit_price,'amount',amount,'payment',payment_status)
          ORDER BY sold_on,id) AS rows FROM agripak.harvest_sales WHERE (farm_id,harvest_id)=(h.farm_id,h.id)) s
        WHERE h.farm_id=$1 AND ($3::uuid[] IS NULL OR c.field_id=ANY($3)) ORDER BY h.harvested_on DESC,h.id`,[farm,role==='owner'||role==='accountant',fields]);
    });
  }

  harvest(user:Identity,farm:string,body:HarvestInput,id?:string) {
    return this.run(user,farm,id?'manageOperations':'recordField',async db=>{
      const role=await this.access.require(db,farm,user.id,id?'manageOperations':'recordField');
      const fields=await this.access.fieldScope(db,farm,user.id,role);
      if(fields&&!(await db.query('SELECT id FROM agripak.crop_cycles WHERE farm_id=$1 AND id=$2 AND field_id=ANY($3::uuid[])',[farm,body.cycleId,fields])).length) {
        throw new NotFoundException('Crop cycle unavailable.');
      }
      const [cycle] = await db.query(`SELECT c.starts_on::text,c.status,(f.area_ha*2.4710538147)::numeric(16,6) AS acres
        FROM agripak.crop_cycles c JOIN agripak.fields f ON (f.farm_id,f.id)=(c.farm_id,c.field_id)
        WHERE c.farm_id=$1 AND c.id=$2 FOR SHARE OF c,f`,[farm,body.cycleId]);
      const kg = kilograms(body.quantity,body.unit),loss = kilograms(body.loss ?? 0,body.unit);
      if (!cycle || cycle.status==='cancelled' || body.date<cycle.starts_on || body.date>today() || loss>=kg || kg>=1e12) {
        throw new BadRequestException('Choose a valid crop cycle, harvest date and production quantity. Losses must be below production.');
      }
      if (id) {
        const [existing] = await db.query('SELECT id FROM agripak.harvest_records WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,id]);
        if (!existing) throw new NotFoundException('Harvest unavailable.');
        if ((await db.query('SELECT 1 FROM agripak.harvest_sales WHERE farm_id=$1 AND harvest_id=$2 LIMIT 1',[farm,id])).length) {
          throw new ConflictException('Harvests with recorded sales are locked.');
        }
      }
      const params = [farm,body.cycleId,body.date,kg,body.unit,loss,body.quality?.trim() || null,body.storage?.trim() || null,body.notes?.trim() || null,cycle.acres];
      const [saved] = id ? await db.query(`WITH changed AS (UPDATE agripak.harvest_records SET cycle_id=$2,harvested_on=$3,quantity_kg=$4,unit=$5,
        loss_kg=$6,quality_grade=$7,storage=$8,notes=$9,acres=$10 WHERE farm_id=$1 AND id=$11 RETURNING id,code) SELECT * FROM changed`,[...params,id])
        : await db.query(`INSERT INTO agripak.harvest_records (farm_id,cycle_id,harvested_on,quantity_kg,unit,loss_kg,quality_grade,storage,notes,acres)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,code`,params);
      return saved;
    });
  }

  sale(user:Identity,farm:string,harvestId:string,body:SaleInput) {
    return this.run(user,farm,'manageFinances',async db=>{
      const [h] = await db.query(`SELECT h.*,h.harvested_on::text AS date,c.field_id FROM agripak.harvest_records h
        JOIN agripak.crop_cycles c ON (c.farm_id,c.id)=(h.farm_id,h.cycle_id) WHERE h.farm_id=$1 AND h.id=$2 FOR UPDATE OF h`,[farm,harvestId]);
      if (!h) throw new NotFoundException('Harvest unavailable.');
      const kg = kilograms(body.quantity,body.unit);
      const [prior] = await db.query(`SELECT id,(harvest_id=$3 AND buyer=$4 AND sold_on=$5 AND quantity_kg=$6 AND unit=$7 AND unit_price=$8) AS same
        FROM agripak.harvest_sales WHERE farm_id=$1 AND id=$2`,[farm,body.operationId,harvestId,body.buyer.trim(),body.date,kg,body.unit,body.price]);
      if (prior) {
        if (!prior.same) throw new ConflictException('This sale identifier is already in use.');
        return {id:prior.id};
      }
      const [total] = await db.query(`SELECT ($3::numeric-$4::numeric-coalesce(sum(quantity_kg),0)) >= $5::numeric AS fits
        FROM agripak.harvest_sales WHERE farm_id=$1 AND harvest_id=$2`,[farm,harvestId,h.quantity_kg,h.loss_kg,kg]);
      if (!total.fits) throw new ConflictException('Sale exceeds the available produce.');
      if (body.date<h.date || body.date>today() || cents(body.quantity*body.price)<1) throw new BadRequestException('Enter a valid sale date and price.');
      const [sale] = await db.query(`INSERT INTO agripak.harvest_sales
        (id,farm_id,harvest_id,buyer,sold_on,quantity_kg,unit,unit_price,amount,payment_status)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,round($9::numeric*$8::numeric,2),$10) RETURNING id,amount`,
        [body.operationId,farm,harvestId,required(body.buyer),body.date,kg,body.unit,body.price,body.quantity,body.payment]);
      await db.query(`INSERT INTO agripak.financial_transactions
        (farm_id,direction,category,amount,occurred_on,notes,field_id,cycle_id,sale_id,payment_status)
        VALUES($1,'income','Produce sales',$2,$3,$4,$5,$6,$7,$8)`,[farm,sale.amount,body.date,body.buyer.trim(),h.field_id,h.cycle_id,sale.id,body.payment]);
      return {id:sale.id};
    });
  }

  settle(user:Identity,farm:string,id:string) {
    return this.run(user,farm,'manageFinances',async db=>{
      const [row] = await db.query('SELECT sale_id FROM agripak.financial_transactions WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,id]);
      if (!row) throw new NotFoundException('Transaction unavailable.');
      await db.query("UPDATE agripak.financial_transactions SET payment_status='paid' WHERE farm_id=$1 AND id=$2",[farm,id]);
      if (row.sale_id) await db.query("UPDATE agripak.harvest_sales SET payment_status='paid' WHERE farm_id=$1 AND id=$2",[farm,row.sale_id]);
      return {id};
    });
  }

  async field(db:EntityManager,farm:string,field?:string,cycle?:string) {
    if (cycle) {
      const [row] = await db.query('SELECT field_id FROM agripak.crop_cycles WHERE farm_id=$1 AND id=$2 FOR SHARE',[farm,cycle]);
      if (!row || (field && row.field_id!==field)) throw new BadRequestException('Choose a crop cycle in the selected field and farm.');
      return row.field_id as string;
    }
    if (field && !(await db.query('SELECT id FROM agripak.fields WHERE farm_id=$1 AND id=$2 FOR SHARE',[farm,field])).length) {
      throw new BadRequestException('Choose a field from this farm.');
    }
    return field ?? null;
  }

  transaction(user:Identity,farm:string,body:TransactionInput) {
    return this.run(user,farm,'manageFinances',async db=>{
      const field = await this.field(db,farm,body.fieldId,body.cycleId);
      if (body.budgetId) {
        const [budget] = await db.query('SELECT field_id,status,request_id FROM agripak.farm_budgets WHERE farm_id=$1 AND id=$2 FOR SHARE',[farm,body.budgetId]);
        if (!budget || budget.status!=='approved' || budget.request_id || body.direction!=='expense' || (budget.field_id && budget.field_id!==field)) {
          throw new BadRequestException('Choose an approved standalone budget matching the expense and field.');
        }
      }
      const [saved] = await db.query(`INSERT INTO agripak.financial_transactions
        (farm_id,direction,category,amount,occurred_on,notes,field_id,cycle_id,payment_status,budget_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,code`,[farm,body.direction,required(body.category),body.amount,body.date,
        required(body.description),field,body.cycleId ?? null,body.payment,body.budgetId ?? null]);
      return saved;
    });
  }

  budget(user:Identity,farm:string,body:BudgetInput) {
    return this.run(user,farm,'manageOperations',async db=>{
      let field = await this.field(db,farm,body.fieldId);
      if (body.requestId) {
        const [request] = await db.query('SELECT field_id,status FROM agripak.resource_requests WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,body.requestId]);
        if (!request || !['approved','partial','fulfilled'].includes(request.status) || (field && field!==request.field_id)) {
          throw new BadRequestException('Choose an approved resource request with a matching field.');
        }
        field = request.field_id;
      }
      const [saved] = await db.query(`INSERT INTO agripak.farm_budgets(farm_id,field_id,request_id,purpose,amount)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(farm_id,request_id) DO NOTHING RETURNING id`,[farm,field,body.requestId ?? null,required(body.purpose),body.amount]);
      if (!saved) throw new ConflictException('This resource request already has a budget.');
      return saved;
    });
  }

  budgetAction(user:Identity,farm:string,id:string,body:BudgetAction) {
    return this.run(user,farm,body.action==='disburse'?'manageFinances':'approveBudget',async db=>{
      const [row] = await db.query('SELECT * FROM agripak.farm_budgets WHERE farm_id=$1 AND id=$2 FOR UPDATE',[farm,id]);
      if (!row) throw new NotFoundException('Budget unavailable.');
      const amount = body.amount ?? (body.action==='approve'? Number(row.amount):0);
      const prior = body.operationId && row.history.find((event:{operationId?:string})=>event.operationId===body.operationId);
      if (prior) {
        if (prior.action!==body.action || cents(prior.amount)!==cents(amount)) throw new ConflictException('This budget action identifier is already in use.');
        return {id,status:row.status};
      }
      if (body.action==='disburse' ? row.status!=='approved' || !amount || cents(Number(row.disbursed))+cents(amount)>cents(Number(row.approved))
        : row.status!=='pending' || (body.action==='approve' && cents(amount)>cents(Number(row.amount)))) {
        throw new ConflictException('This decision or amount is unavailable for the budget.');
      }
      const status = body.action==='reject'?'rejected':'approved';
      await db.query(`UPDATE agripak.farm_budgets SET status=$3,approved=CASE WHEN $4='approve' THEN $5 ELSE approved END,
        disbursed=disbursed+CASE WHEN $4='disburse' THEN $5 ELSE 0 END,history=history || $6::jsonb WHERE farm_id=$1 AND id=$2`,
        [farm,id,status,body.action,amount,JSON.stringify([{action:body.action,amount,operationId:body.operationId,by:user.id,at:new Date().toISOString()}])]);
      return {id,status};
    });
  }

  loan(user:Identity,farm:string,body:LoanInput) {
    return this.run(user,farm,'approveBudget',async db=>{
      if (body.date>today() || cents(body.principal)<body.months) throw new BadRequestException('Enter a valid borrowing date and principal for the repayment term.');
      const [loan] = await db.query(`INSERT INTO agripak.farm_loans (farm_id,lender,purpose,borrowed_on,principal,annual_rate,terms)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,code`,[farm,required(body.lender),required(body.purpose),body.date,body.principal,body.rate,body.months]);
      await db.query(`INSERT INTO agripak.loan_installments(farm_id,loan_id,due_on,principal,interest)
        SELECT $1,$2,($3::date+make_interval(months=>n))::date,
        CASE WHEN n=$6 THEN $4::numeric-trunc($4::numeric/$6,2)*(n-1) ELSE trunc($4::numeric/$6,2) END,
        round(($4::numeric-trunc($4::numeric/$6,2)*(n-1))*$5::numeric/1200,2)
        FROM generate_series(1,$6::int) n`,[farm,loan.id,body.date,body.principal,body.rate,body.months]);
      return loan;
    });
  }

  payment(user:Identity,farm:string,id:string,body:PaymentInput) {
    return this.run(user,farm,'manageFinances',async db=>{
      const [installment] = await db.query(`SELECT i.principal,i.interest,l.borrowed_on::text AS date FROM agripak.loan_installments i
        JOIN agripak.farm_loans l ON (l.farm_id,l.id)=(i.farm_id,i.loan_id) WHERE i.farm_id=$1 AND i.id=$2 FOR UPDATE OF i`,[farm,id]);
      if (!installment) throw new NotFoundException('Installment unavailable.');
      const [prior] = await db.query(`SELECT (installment_id=$3 AND paid_on=$4 AND principal=$5 AND interest=$6) AS same
        FROM agripak.loan_payments WHERE farm_id=$1 AND id=$2`,[farm,body.operationId,id,body.date,body.principal,body.interest]);
      if (prior) {
        if (!prior.same) throw new ConflictException('This payment identifier is already in use.');
        return {id:body.operationId};
      }
      const [paid] = await db.query(`SELECT coalesce(sum(principal),0) AS principal,coalesce(sum(interest),0) AS interest
        FROM agripak.loan_payments WHERE farm_id=$1 AND installment_id=$2`,[farm,id]);
      if (!(body.principal+body.interest) || body.date<installment.date || body.date>today()) throw new BadRequestException('Enter a valid repayment date and amount.');
      if (cents(Number(paid.principal))+cents(body.principal)>cents(Number(installment.principal)) ||
        cents(Number(paid.interest))+cents(body.interest)>cents(Number(installment.interest))) throw new ConflictException('Payment exceeds the installment balance.');
      return (await db.query(`INSERT INTO agripak.loan_payments(id,farm_id,installment_id,paid_on,principal,interest)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[body.operationId,farm,id,body.date,body.principal,body.interest]))[0];
    });
  }

  snapshot(user:Identity,farm:string|undefined,filter:FinanceFilter) {
    return this.database.run(async db=>{
      const farms = farm ? (await this.access.require(db,farm,user.id,'manageFinances'),[farm])
        : (await db.query("SELECT farm_id FROM agripak.farm_memberships WHERE user_id=$1 AND role::text IN ('owner','accountant') FOR SHARE",[user.id]))
          .map((row:{farm_id:string})=>row.farm_id);
      if (filter.from && filter.to && filter.from>filter.to) throw new BadRequestException('Start date must precede end date.');
      return financeSnapshot(db,farms,filter);
    });
  }

  fieldDetails(user:Identity,farm:string,field:string) {
    return this.run(user,farm,'manageFinances',async db=>{
      await this.field(db,farm,field);
      return fieldResources(db,farm,field);
    });
  }

  loans(user:Identity,farm:string) {
    return this.run(user,farm,'manageFinances',db=>loanBook(db,[farm]));
  }
}
