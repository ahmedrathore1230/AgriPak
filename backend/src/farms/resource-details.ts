
import { BadRequestException } from '@nestjs/common';
import { isEmail, isISO8601 } from 'class-validator';
import { ResourceKind } from './resource.dto.js';

const workerRequired = ['fatherName','gender','birthDate','cnic','address','city','emergencyName','emergencyRelationship',
  'emergencyPhone','joiningDate','designation','employmentType','experience','compensation','frequency'];
const equipmentRequired = ['category','subcategory','ownership'];
const numbers = ['experience','compensation','purchasePrice','rentalCost','rentalDays','maintenanceCost','manufacturingYear','loadCapacity'];
const vehicleKeys = ['vehicleType','manufacturingYear','registrationNumber','chassisNumber','engineNumber','registeredOwner','fuelType','loadCapacity'];
const dates = ['birthDate','joiningDate','purchaseDate','rentalDate','maintenanceDate','nextMaintenance'];
const categories: Record<string,string[]> = {
  Machinery:['Heavy Machinery','Light Machinery'],Tools:['Manual Tools','Powered Tools'],
  Irrigation:['Pumps','Sprinklers','Drip Systems'],Transportation:['Trailers','Farm Vehicles'],Other:['General Equipment'],
};
const choices: Record<string,string[]> = {
  gender:['Male','Female','Other'],employmentType:['Permanent','Seasonal','Contract'],
  frequency:['Daily','Weekly','Monthly'],ownership:['Owned','Rented','Leased'],
};
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && isISO8601(value,{strict:true});

export function validateDetails(kind: ResourceKind, input: Record<string,unknown>) {
  const worker = kind === ResourceKind.Workforce;
  if (!worker && kind !== ResourceKind.Equipment) throw new BadRequestException('Details are unavailable for this resource.');
  const required = worker ? workerRequired : equipmentRequired;
  const optional = worker ? ['email','notes'] : ['manufacturer','model','serial','purchasePrice','purchaseDate',
    'supplier','rentalCost','rentalDays','rentalDate','maintenanceDate','nextMaintenance','maintenanceCost','storage','notes',...vehicleKeys];
  const result: Record<string,string|number> = {};
  for (const [key,raw] of Object.entries(input)) {
    if (![...required,...optional].includes(key)) throw new BadRequestException('Unknown registration field.');
    if (numbers.includes(key)) {
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 999999999 ||
        ((key === 'experience' || key === 'rentalDays') && !Number.isInteger(raw)) ||
        (key === 'experience' && raw > 80) || (key === 'rentalDays' && raw === 0)) {
        throw new BadRequestException('Invalid ' + key + '.');
      }
      result[key] = raw;
      continue;
    }
    if (typeof raw !== 'string' || raw.trim().length > 500) throw new BadRequestException('Invalid ' + key + '.');
    const value = raw.trim();
    if (!value) continue;
    if ((dates.includes(key) && !validDate(value)) || (choices[key] && !choices[key].includes(value))) {
      throw new BadRequestException('Invalid ' + key + '.');
    }
    result[key] = value;
  }
  if (required.some(key => result[key] === undefined)) throw new BadRequestException('Complete all required registration fields.');
  if (worker) {
    const cnic = String(result.cnic);
    if (!/^(?:\d{5}[ -]\d{7}[ -]\d|\d{13})$/.test(cnic)) throw new BadRequestException('Use CNIC format 00000-0000000-0.');
    result.cnic = cnic.replace(/\D/g,'').replace(/^(\d{5})(\d{7})(\d)$/,'$1-$2-$3');
    if (!/^[+\d][\d -]{6,24}$/.test(String(result.emergencyPhone)) || (result.email && !isEmail(String(result.email)))) {
      throw new BadRequestException('Check the emergency phone or email format.');
    }
    if (String(result.birthDate) >= String(result.joiningDate) || String(result.joiningDate) > new Date().toISOString().slice(0,10)) {
      throw new BadRequestException('Birth must precede joining, and joining cannot be in the future.');
    }
  } else {
    if (!categories[String(result.category)]?.includes(String(result.subcategory))) throw new BadRequestException('Select a subcategory for this category.');
    if (result.category !== 'Transportation') for (const key of vehicleKeys) delete result[key];
    else {
      const year = result.manufacturingYear;
      if (year !== undefined && (typeof year!=='number' || !Number.isInteger(year) || year<1886 || year>new Date().getUTCFullYear()+1)) {
        throw new BadRequestException('Enter a valid manufacturing year.');
      }
    }
    if (result.ownership === 'Owned') { delete result.rentalCost; delete result.rentalDays; delete result.rentalDate; }
    else {
      delete result.purchaseDate; delete result.purchasePrice;
      if (result.rentalCost === undefined || !result.rentalDays) throw new BadRequestException('Enter rental charges and duration.');
    }
    if (result.maintenanceDate && result.nextMaintenance && result.nextMaintenance < result.maintenanceDate) {
      throw new BadRequestException('Next maintenance must follow the last maintenance date.');
    }
  }
  return result;
}
