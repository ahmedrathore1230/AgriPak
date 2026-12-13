import { useEffect, useRef } from 'react';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';
import { ChartNoAxesCombined, CircleCheck, Inbox, X } from 'lucide-react';

export function Button({ className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`ui-button ${className}`} {...props}/>;
}

export function PageHeading({ section, title, children }: { section: string; title: string; children?: ReactNode }) {
  return <header className="ws-heading"><p className="ws-eyebrow">{section}</p><h1>{title}</h1>{children && <p>{children}</p>}</header>;
}

export function StatCard({ label, value, detail, icon }: { label: string; value: ReactNode; detail: string; icon: ReactNode }) {
  return <section className="ws-card ws-stat"><div>{icon}<span>{label}</span></div><strong>{value}</strong><small>{detail}</small></section>;
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className="ws-badge">{children}</span>;
}

export function EmptyState({ title, children, icon = <Inbox size={24}/> }: { title: string; children: ReactNode; icon?: ReactNode }) {
  return <div className="ws-empty"><span>{icon}</span><h2>{title}</h2><p>{children}</p></div>;
}

export function Skeleton({ label }: { label: string }) {
  return <div className="ws-card ws-skeleton" role="status"><span className="sr-only">{label}</span><i/><i/><i/></div>;
}

export function DataTable<T>({ rows, rowKey, columns, label }: {
  rows: T[]; rowKey: (row: T) => string; columns: { title: string; cell: (row: T) => ReactNode }[]; label: string;
}) {
  return <div className="ws-table-wrap"><table aria-label={label}><thead><tr>{columns.map(column =>
    <th key={column.title} scope="col">{column.title}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={rowKey(row)}>{columns.map(column => <td key={column.title}>{column.cell(row)}</td>)}</tr>)}</tbody></table></div>;
}

export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="ws-field">{label}<input {...props}/></label>;
}

export function Modal({ title, open, onClose, children, preventClose = false }: { title: string; open: boolean; onClose: () => void; children: ReactNode; preventClose?: boolean }) {
  const reference = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = reference.current;
    if (open && !dialog?.open) dialog?.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);
  return <dialog ref={reference} className="ws-dialog" aria-label={title} onClose={onClose}
    onCancel={event => { if (preventClose) event.preventDefault(); }} onClick={event => {
    if (!preventClose && event.target === event.currentTarget) reference.current?.close();
  }}>
    <div className="ws-dialog-inner"><header><h2>{title}</h2><Button aria-label="Close dialog" disabled={preventClose} onClick={onClose}><X size={20}/></Button></header>{children}</div>
  </dialog>;
}

export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return <div className="ws-toast"><span role="status"><CircleCheck size={18}/>{message}</span><Button aria-label="Dismiss notification" onClick={onDismiss}><X size={16}/></Button></div>;
}

export function ChartContainer({ title, children }: { title: string; children?: ReactNode }) {
  return <section className="ws-card"><h2>{title}</h2>{children ?? <EmptyState title="No chart data" icon={<ChartNoAxesCombined size={24}/>}>Charts will appear here once this workspace has reportable records.</EmptyState>}</section>;
}
