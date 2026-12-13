import { Sprout } from 'lucide-react';
import { Link } from 'react-router';

export function Brand({ compact = false }: { compact?: boolean }) {
  return <Link className="ap-brand" to="/" aria-label="AgriPak home">
    <span className="ap-mark"><Sprout size={21} aria-hidden="true"/></span>
    {!compact && <span>AgriPak<span className="brand-dot">.</span></span>}
  </Link>;
}
