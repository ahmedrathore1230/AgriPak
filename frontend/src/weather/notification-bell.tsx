
import { useEffect,useState } from 'react';
import { Link } from 'react-router';
import { Bell } from 'lucide-react';
import { accountApi } from '../auth/supabase';
import { recordError } from '../farms/records';
import { scheduleTime,usePlanning } from '../planning/planning-data';
import { PlanningFeedback } from '../planning/planning-ui';
import { Badge,Button,EmptyState,Modal } from '../ui/workspace-ui';
import './notification-bell.css';

type Notice={id:string;title:string;body:string;farmId:string;farm:string;activityId?:string;createdAt:string;readAt?:string};
export function NotificationBell({selectFarm}:{selectFarm:(farm:string)=>void}) {
  const notices=usePlanning<{entries:Notice[];unread:number}>('/notifications');
  const [open,setOpen]=useState(false);
  const [pending,setPending]=useState('');
  const [error,setError]=useState('');
  const {reload}=notices;
  useEffect(()=>{
    const timer=window.setInterval(reload,60000);
    return ()=>window.clearInterval(timer);
  },[]); // reload uses only state setters
  async function mark(notice:Notice) {
    setPending(notice.id);setError('');
    try {await accountApi.patch('/notifications/'+notice.id,{read:!notice.readAt});reload();}
    catch(failure){setError(recordError(failure));}
    finally{setPending('');}
  }
  const count=notices.data?.unread ?? 0;
  return <>
    <Button className="ws-icon weather-bell" aria-label={count?'Notifications · '+count+' unread':'Notifications'}
      onClick={()=>{setOpen(true);reload();}}><Bell size={19}/>{count>0&&<span aria-hidden="true">{count>99?'99+':count}</span>}</Button>
    <Modal title="Notifications" open={open} onClose={()=>setOpen(false)}>
      <div className="record-dialog">
        {error&&<p role="alert">{error}</p>}
        {!notices.data?<PlanningFeedback label="Loading notifications" error={notices.error} retry={reload}/>:
          notices.data.entries.length?<ul className="weather-notices">{notices.data.entries.map(notice=><li key={notice.id}>
            <div><strong>{notice.title}</strong>{!notice.readAt&&<Badge>Unread</Badge>}</div>
            <small>{notice.farm} · {scheduleTime(notice.createdAt)}</small><p>{notice.body}</p>
            <div className="record-actions"><Button disabled={!!pending} onClick={()=>void mark(notice)}>{notice.readAt?'Mark unread':'Mark read'}</Button>
              {notice.activityId&&<Link to={'/dashboard/activity?activity='+notice.activityId}
                onClick={()=>{selectFarm(notice.farmId);setOpen(false);}}>View activity</Link>}</div>
          </li>)}</ul>:<EmptyState title="No notifications">Weather alerts for scheduled farm activities appear here.</EmptyState>}
      </div>
    </Modal>
  </>;
}
