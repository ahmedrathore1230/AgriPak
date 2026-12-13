import { ArrowLeft } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { Link, useLocation, useOutlet } from 'react-router';
import { useState } from 'react';
import { logout, messageFor } from '../auth/supabase';
import { useSession } from '../auth/session';
import { Brand } from '../ui/brand';

export function AccountLayout() {
  const reduced = useReducedMotion();
  const { pathname } = useLocation();
  const outlet = useOutlet();
  const picture = pathname === '/register' ? 'pic2' : pathname === '/login' ? 'pic3' : 'pic4';
  return <main className="account-shell">
    <div className="account-form-side"><header className="account-header"><Brand/><Link to="/" className="account-home"><ArrowLeft size={16}/> Home</Link></header>
      <div className="account-wrap">
        <motion.section key={pathname} className="account-card"
          initial={reduced ? false : { opacity: 0, y: 9 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduced ? 0 : .18 }}>
          {outlet}
        </motion.section>
      </div>
    </div>
    <div className="account-photo" aria-hidden="true">
      <img src={`/assets/images/${picture}.jpg`} alt=""/>
      <div><p>PRECISION AGRICULTURE</p><strong>Closer to <em>the field.</em></strong></div>
    </div>
  </main>;
}

export function Unauthorized() {
  const { session } = useSession();
  const [message, setMessage] = useState('');
  return <><h1>Access unavailable</h1><p>Verify your email or ask the farm owner to check your membership.</p>
    {session ? <button onClick={() => void logout().catch(err => setMessage(messageFor(err)))}>Sign out</button> : <Link to="/login">Sign in</Link>}
    <p role="status">{message}</p></>;
}
