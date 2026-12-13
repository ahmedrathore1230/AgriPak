
CREATE SEQUENCE agripak.operations_code START 100;
CREATE FUNCTION agripak.operations_reference(prefix text) RETURNS text LANGUAGE sql VOLATILE
SET search_path=pg_catalog AS $$
 SELECT prefix || '-' || n FROM (SELECT nextval('agripak.operations_code')::text AS n) seq
$$;
ALTER TABLE agripak.harvest_records ADD COLUMN code text NOT NULL UNIQUE DEFAULT agripak.operations_reference('HRV'),
  ADD COLUMN unit text NOT NULL DEFAULT 'kg' CHECK(unit IN ('kg','tonne','maund')),
  ADD COLUMN loss_kg numeric(16,4) NOT NULL DEFAULT 0 CHECK(loss_kg>=0 AND loss_kg<quantity_kg),
  ADD COLUMN storage text, ADD COLUMN acres numeric(16,6) CHECK(acres>0), ADD UNIQUE(farm_id,id);

CREATE TABLE agripak.harvest_sales (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid NOT NULL, harvest_id uuid NOT NULL,
 buyer text NOT NULL, sold_on date NOT NULL, quantity_kg numeric(16,4) NOT NULL CHECK(quantity_kg>0),
 unit text NOT NULL CHECK(unit IN ('kg','tonne','maund')), unit_price numeric(16,4) NOT NULL CHECK(unit_price>0),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 payment_status text NOT NULL CHECK(payment_status IN ('unpaid','paid')),
 FOREIGN KEY(farm_id,harvest_id) REFERENCES agripak.harvest_records(farm_id,id),
 UNIQUE(farm_id,id)
);

CREATE TABLE agripak.farm_budgets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid NOT NULL REFERENCES agripak.farms(id),
 field_id uuid, request_id uuid, purpose text NOT NULL, requested_on date NOT NULL DEFAULT current_date,
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 approved numeric(18,2) NOT NULL DEFAULT 0 CHECK(approved>=0 AND approved<=amount),
 disbursed numeric(18,2) NOT NULL DEFAULT 0 CHECK(disbursed>=0 AND disbursed<=approved),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 history jsonb NOT NULL DEFAULT '[]', UNIQUE(farm_id,id), UNIQUE(farm_id,request_id),
 FOREIGN KEY(farm_id,field_id) REFERENCES agripak.fields(farm_id,id),
 FOREIGN KEY(farm_id,request_id) REFERENCES agripak.resource_requests(farm_id,id)
);

ALTER TABLE agripak.financial_transactions ADD COLUMN code text NOT NULL UNIQUE DEFAULT agripak.operations_reference('FIN'),
 ADD COLUMN field_id uuid, ADD COLUMN cycle_id uuid, ADD COLUMN sale_id uuid, ADD COLUMN budget_id uuid,
 ADD COLUMN payment_status text NOT NULL DEFAULT 'paid' CHECK(payment_status IN ('paid','unpaid')),
 ADD FOREIGN KEY(farm_id,field_id) REFERENCES agripak.fields(farm_id,id),
 ADD FOREIGN KEY(farm_id,cycle_id) REFERENCES agripak.crop_cycles(farm_id,id),
 ADD FOREIGN KEY(farm_id,sale_id) REFERENCES agripak.harvest_sales(farm_id,id),
 ADD FOREIGN KEY(farm_id,budget_id) REFERENCES agripak.farm_budgets(farm_id,id),
 ADD UNIQUE(farm_id,sale_id);

CREATE TABLE agripak.farm_loans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE DEFAULT agripak.operations_reference('LOAN'),
 farm_id uuid NOT NULL REFERENCES agripak.farms(id), lender text NOT NULL, purpose text NOT NULL, borrowed_on date NOT NULL,
 principal numeric(18,2) NOT NULL CHECK(principal>0), annual_rate numeric(8,4) NOT NULL CHECK(annual_rate BETWEEN 0 AND 100),
 terms integer NOT NULL CHECK(terms BETWEEN 1 AND 120), UNIQUE(farm_id,id)
);
CREATE TABLE agripak.loan_installments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid NOT NULL, loan_id uuid NOT NULL, due_on date NOT NULL,
 principal numeric(18,2) NOT NULL CHECK(principal>=0), interest numeric(18,2) NOT NULL CHECK(interest>=0),
 FOREIGN KEY(farm_id,loan_id) REFERENCES agripak.farm_loans(farm_id,id), UNIQUE(farm_id,id), UNIQUE(farm_id,loan_id,due_on)
);
CREATE TABLE agripak.loan_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), farm_id uuid NOT NULL, installment_id uuid NOT NULL, paid_on date NOT NULL,
 principal numeric(18,2) NOT NULL CHECK(principal>=0), interest numeric(18,2) NOT NULL CHECK(interest>=0),
 CHECK(principal+interest>0),
 FOREIGN KEY(farm_id,installment_id) REFERENCES agripak.loan_installments(farm_id,id)
);
CREATE INDEX harvest_sales_harvest ON agripak.harvest_sales(farm_id,harvest_id);
CREATE INDEX loan_payment_installment ON agripak.loan_payments(farm_id,installment_id);
ALTER TABLE agripak.harvest_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.farm_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.farm_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.loan_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE agripak.loan_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON agripak.harvest_sales,agripak.farm_budgets,agripak.farm_loans,agripak.loan_installments,agripak.loan_payments FROM PUBLIC;
