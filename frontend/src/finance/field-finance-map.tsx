
import { useState } from 'react';
import { VisionMap } from '../farms/vision-map';
import type { FieldRecord } from '../farms/records';
import '../farms/farm-workspace.css';

const noop = () => {};
export default function FieldFinanceMap({fields,selected,onPick}:{fields:FieldRecord[];selected?:FieldRecord;onPick:(id:string)=>void}) {
  const [error,setError] = useState('');
  return <><div className="finance-map"><VisionMap fields={fields} selected={selected} edit={null}
    onPick={onPick} onDraft={noop} onError={setError} onReady={noop} claims={[]} overlaps={[]} onBounds={noop} onClaim={noop} onSketch={noop}/></div>
    {error&&<p role="status">{error}</p>}</>;
}
