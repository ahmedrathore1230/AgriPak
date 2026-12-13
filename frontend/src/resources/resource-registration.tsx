
import { useState } from 'react';
import { Field } from '../ui/workspace-ui';
import { Options, optionList } from '../planning/planning-ui';

export type Details = Record<string,string|number>;
type Input = [key:string,label:string,type?:string,required?:boolean,choices?:string[]];
export const equipmentCategories: Record<string,string[]> = {
  Machinery:['Heavy Machinery','Light Machinery'],Tools:['Manual Tools','Powered Tools'],
  Irrigation:['Pumps','Sprinklers','Drip Systems'],Transportation:['Trailers','Farm Vehicles'],Other:['General Equipment'],
};
const personal: Input[] = [
  ['fatherName',"Father’s name",'text',true],['gender','Gender','text',true,['Male','Female','Other']],['birthDate','Date of birth','date',true],
  ['cnic','CNIC (00000-0000000-0)','text',true],['email','Email','email'],['address','Residential address','text',true],['city','City','text',true],
];
const emergency: Input[] = [['emergencyName','Contact name','text',true],['emergencyRelationship','Relationship','text',true],['emergencyPhone','Emergency phone','tel',true]];
const employment: Input[] = [
  ['joiningDate','Joining date','date',true],['designation','Designation','text',true],['experience','Experience (years)','number',true],
  ['employmentType','Employment type','text',true,['Permanent','Seasonal','Contract']],['compensation','Compensation (PKR)','number',true],
  ['frequency','Payment frequency','text',true,['Daily','Weekly','Monthly']],
];
const identification: Input[] = [['manufacturer','Manufacturer'],['model','Model'],['serial','Serial number'],['storage','Storage location']];
const vehicle: Input[] = [['vehicleType','Vehicle type'],['manufacturingYear','Manufacturing year','number'],
  ['registrationNumber','Registration number'],['chassisNumber','Chassis number'],['engineNumber','Engine number'],
  ['registeredOwner','Registered owner or company'],['fuelType','Fuel type'],['loadCapacity','Load capacity (kg)','number']];
const owned: Input[] = [['purchasePrice','Purchase price (PKR)','number'],['purchaseDate','Purchase date','date']];
const rented: Input[] = [['rentalCost','Total rental charges (PKR)','number',true],['rentalDays','Rental duration (days)','number',true],['rentalDate','Rental start date','date']];
const maintenance: Input[] = [['maintenanceDate','Last maintenance date','date'],['nextMaintenance','Next maintenance date','date'],['maintenanceCost','Recorded maintenance cost (PKR)','number']];

const detailsFields = [...personal,...emergency,...employment,...identification,...vehicle,...owned,...rented,...maintenance,
  ['category','Category'],['subcategory','Subcategory'],['ownership','Ownership'],['supplier','Supplier'],['notes','Notes']] as Input[];

export function readDetails(form: FormData): Details {
  const entries: [string,string|number][] = [];
  for (const [key,,type] of detailsFields) {
    const value = String(form.get('detail-' + key) ?? '').trim();
    if (value) entries.push([key,type === 'number' ? Number(value) : value]);
  }
  return Object.fromEntries(entries);
}

function Section({title,fields,details}: {title:string;fields:Input[];details?:Details}) {
  return <fieldset className="resource-registration"><legend>{title}</legend><div className="resource-form-grid">
    {fields.map(([key,label,type,required,choices]) => choices
      ? <Options key={key} name={'detail-' + key} label={label} value={String(details?.[key] ?? '')}
        options={choices.map(item=>({id:item,label:item}))}/>
      : <Field key={key} label={label} name={'detail-' + key} type={type} required={required} defaultValue={details?.[key]}
        maxLength={500} min={type === 'number' ? key==='rentalDays'?1:0 : undefined}
        step={type === 'number' ? ['experience','rentalDays'].includes(key)?1:'0.01' : undefined}
        pattern={key==='cnic'?'[0-9]{5}-[0-9]{7}-[0-9]':undefined}/>)}
  </div></fieldset>;
}

export function Registration({worker,details}: {worker:boolean;details?:Details}) {
  const [category,setCategory] = useState(String(details?.category ?? ''));
  const [subcategory,setSubcategory] = useState(String(details?.subcategory ?? ''));
  const [ownership,setOwnership] = useState(String(details?.ownership ?? 'Owned'));
  return <>
    {worker ? <>
      <Section title="Personal information" fields={personal} details={details}/>
      <Section title="Emergency contact" fields={emergency} details={details}/>
      <Section title="Employment and compensation" fields={employment} details={details}/>
    </> : <>
      <fieldset className="resource-registration"><legend>Asset classification</legend><div className="resource-form-grid">
        <Options label="Category" name="detail-category" options={Object.keys(equipmentCategories).map(id=>({id,label:id}))} value={category}
          onChange={next=>{setCategory(next);setSubcategory('');}}/>
        <Options label="Subcategory" name="detail-subcategory" options={(equipmentCategories[category] ?? []).map(id=>({id,label:id}))}
          value={subcategory} onChange={setSubcategory}/>
      </div></fieldset>
      <Section title="Identification and storage" fields={identification} details={details}/>
      {category==='Transportation' && <Section title="Vehicle details" fields={vehicle} details={details}/>}
      <fieldset className="resource-registration"><legend>Ownership</legend><div className="resource-form-grid">
        <Options label="Ownership type" name="detail-ownership" options={optionList({Owned:'Owned',Rented:'Rented',Leased:'Leased'})}
          value={ownership} onChange={setOwnership}/>
        <Field label="Supplier" name="detail-supplier" defaultValue={details?.supplier} maxLength={160}/>
      </div></fieldset>
      <Section key={ownership} title={ownership === 'Owned' ? 'Purchase information' : 'Rental information'}
        fields={ownership === 'Owned' ? owned : rented} details={details}/>
      <Section title="Maintenance" fields={maintenance} details={details}/>
    </>}
    <label className="ws-field">Additional notes<textarea name="detail-notes" rows={3} maxLength={500} defaultValue={details?.notes}/></label>
  </>;
}

export function RegistrationDetails({details}: {details?:Details}) {
  const present = detailsFields.filter(([key])=>details?.[key] !== undefined);
  return present.length ? <dl className="resource-detail-grid">
    {present.map(([key,label])=><div key={key}><dt>{key==='cnic'?'CNIC':label}</dt><dd>{details?.[key]}</dd></div>)}
  </dl> : <p className="planner-note">No extended registration details recorded.</p>;
}
