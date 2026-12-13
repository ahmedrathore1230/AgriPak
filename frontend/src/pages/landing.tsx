import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { ArrowDown, ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, CloudSun, Layers3, Leaf, Map, Menu, Package, Pause, Play, ScanLine, Sprout, Tractor, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { Brand } from '../ui/brand';
import './landing.css';

const img = (id: number) => `/assets/images/pic${id}.jpg`;
const links = [['Home', '#home'], ['Platform', '#platform'], ['Features', '#features'], ['Farm Vision', '#vision'], ['AI Intelligence', '#intelligence']];

function Navigation() {
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const update = () => setSolid(window.scrollY > 28);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return <header className={`landing-nav ${solid || open ? 'nav-solid' : ''}`} onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      setOpen(false);
      toggle.current?.focus();
    }
  }}>
    <div className="landing-nav-inner">
      <Brand/>
      <nav id="landing-links" aria-label="Main navigation" className={open ? 'nav-open' : ''}>
        {links.map(([name, href]) => <a key={href} href={href} onClick={() => setOpen(false)}>{name}</a>)}
        <div className="mobile-nav-actions"><Link to="/login">Sign in</Link><Link className="ap-button ap-lime" to="/register">Get started <ArrowUpRight size={16}/></Link></div>
      </nav>
      <div className="landing-nav-actions"><Link to="/login">Sign in</Link><Link className="ap-button ap-lime" to="/register">Get started <ArrowUpRight size={16}/></Link></div>
      <button ref={toggle} className="nav-toggle" type="button" aria-label={open ? 'Close navigation' : 'Open navigation'} aria-expanded={open} aria-controls="landing-links" onClick={() => setOpen(!open)}>{open ? <X/> : <Menu/>}</button>
    </div>
  </header>;
}

function HeroFilm() {
  const [enabled, setEnabled] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const conditions = matchMedia('(min-width: 900px) and (prefers-reduced-motion: no-preference) and (pointer: fine)');
    const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
    const update = () => setEnabled(conditions.matches && !connection?.saveData);
    update();
    conditions.addEventListener('change', update);
    connection?.addEventListener('change', update);
    return () => {
      conditions.removeEventListener('change', update);
      connection?.removeEventListener('change', update);
    };
  }, []);
  useEffect(() => {
    if (!enabled || failed || !player.current) return;
    let current = true;
    void player.current.play().catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [enabled, failed]);
  return <>
    <img className="hero-poster" src={img(3)} alt="" fetchPriority="high"/>
    {enabled && !failed && <video ref={player} className={playing ? 'hero-film playing' : 'hero-film'}
      src="/assets/videos/videoagri1.mp4" poster={img(3)} muted autoPlay loop playsInline preload="none"
      onPlaying={() => { setPlaying(true); setPaused(false); }} onPause={() => setPaused(true)}
      onError={() => setFailed(true)} aria-hidden="true"/>}
    {enabled && playing && !failed && <button className="hero-playback" type="button" aria-label={paused ? 'Play background video' : 'Pause background video'} onClick={() => {
      const video = player.current;
      if (!video) return;
      if (video.paused) void video.play().catch(() => setFailed(true));
      else video.pause();
    }}>{paused ? <Play size={17}/> : <Pause size={17}/>}</button>}
  </>;
}

const capabilities = [
  { title: 'Crops & seasons', desc: 'Plan each season from sowing to harvest.', asset: 2, icon: CalendarDays, span: 'tall', alt: 'Ripening wheat in a field', to: '/dashboard/crops' },
  { title: 'Irrigation & activity', desc: 'Organize irrigation, fertilizer and pesticide schedules.', asset: 5, icon: CloudSun, span: 'wide', alt: 'Irrigation sprinklers across cultivated land', to: '/dashboard/activity' },
  { title: 'Equipment & workforce', desc: 'Coordinate machinery, people and field tasks.', asset: 6, icon: Tractor, span: '', alt: 'Combine harvester in a wheat field' },
  { title: 'Farm records', desc: 'Organize fields and records across multiple farms.', icon: Package, span: 'plain', to: '/dashboard/farms' },
  { title: 'AI crop intelligence', desc: 'See what image-based crop insights could bring to field decisions.', asset: 1, icon: ScanLine, span: '', alt: 'Close-up of a green leaf and its veins', to: '#intelligence' },
  { title: 'Weather & planning', desc: 'Bring weather context into seasonal decisions.', icon: CloudSun, span: 'plain weather-cap' },
];

function FieldMap() {
  return <figure className="vision-map" data-reveal>
    <svg viewBox="0 0 640 386" role="img" aria-label="Schematic farm map with three example parcels separated by a farm track">
      <defs><pattern id="field-rows" width="14" height="14" patternTransform="rotate(24)" patternUnits="userSpaceOnUse"><path d="M0 1H14" stroke="#e4f4a7" strokeOpacity=".25" strokeWidth="2"/></pattern></defs>
      <path d="M-40 305Q145 231 302 316T680 279 M-12 58Q141 16 256 53T640 33 M75 -36Q127 116 59 405 M562 -32Q505 173 626 410" fill="none" stroke="#cce1aa" strokeOpacity=".17" strokeWidth="2"/>
      <path d="M-18 179Q200 113 353 162T652 123" fill="none" stroke="#cce1aa" strokeOpacity=".5" strokeWidth="2" strokeDasharray="5 7"/>
      <g fill="#739456" fillOpacity=".55" stroke="#bfdc81" strokeWidth="2"><path d="M109 77l184-27 26 86-196 37z"/><path d="M330 51l178 7 19 105-180-26z"/><path d="M127 207l219-40 155 36-40 110-296-8z" fill="#9ac167"/></g>
      <g fill="url(#field-rows)"><path d="M109 77l184-27 26 86-196 37z"/><path d="M330 51l178 7 19 105-180-26z"/><path d="M127 207l219-40 155 36-40 110-296-8z"/></g>
      <g fill="#f3f8df" fontFamily="system-ui" fontSize="13" textAnchor="middle"><text x="211" y="114">PARCEL A</text><text x="427" y="115">PARCEL B</text><text x="318" y="244">PARCEL C</text></g>
      <circle cx="318" cy="267" r="6" fill="#d2ee91"/><circle cx="318" cy="267" r="12" fill="none" stroke="#d2ee91"/>
    </svg>
    <figcaption><span><i/> Example field boundary</span><span>Schematic preview</span></figcaption>
  </figure>;
}

export function LandingPage() {
  const root = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, [hash]);
  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | undefined;
    const scope = root.current;
    void Promise.all([import('gsap'), import('gsap/ScrollTrigger')]).then(([{ default: gsap }, { ScrollTrigger }]) => {
      if (!active || !scope) return;
      gsap.registerPlugin(ScrollTrigger);
      const media = gsap.matchMedia(scope);
      cleanup = () => media.revert();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        for (const element of gsap.utils.toArray<HTMLElement>('[data-reveal]', scope)) {
          gsap.from(element, { opacity: 0, y: 24, duration: .7, ease: 'power2.out',
            scrollTrigger: { trigger: element, start: 'top 93%', once: true } });
        }
        for (const element of gsap.utils.toArray<HTMLElement>('[data-mask]', scope)) {
          gsap.from(element, { clipPath: 'inset(0 0 13% 0)', duration: .95, ease: 'power3.out',
            scrollTrigger: { trigger: element, start: 'top 92%', once: true } });
        }
        const grid = scope.querySelector('.cap-grid');
        if (grid) gsap.from(grid.children, { opacity: 0, y: 24, stagger: .075, duration: .65,
          scrollTrigger: { trigger: grid, start: 'top 92%', once: true } });
      });
      media.add('(min-width: 900px) and (prefers-reduced-motion: no-preference)', () => {
        gsap.to('[data-parallax]', { yPercent: 5, ease: 'none', scrollTrigger: {
          trigger: '#platform', start: 'top bottom', end: 'bottom top', scrub: true,
        } });
      });
    }).catch(() => {
      // The page stays readable if the animation chunk is unavailable.
    });
    return () => { active = false; cleanup?.(); };
  }, []);
  const entrance = (delay: number) => ({ initial: reduced ? false as const : { opacity: 0, y: 25 },
    animate: { opacity: 1, y: 0 }, transition: { duration: reduced ? 0 : .75, delay: reduced ? 0 : delay } });
  return <div className="landing" ref={root}>
    <a className="skip-link" href="#main">Skip to content</a>
    <Navigation/>
    <main id="main">
      <section className="hero" id="home">
        <HeroFilm/>
        <div className="hero-shade"/>
        <div className="landing-frame hero-content">
          <motion.p className="eyebrow hero-eye" {...entrance(.05)}><span/> PRECISION AGRICULTURE FOR PAKISTAN</motion.p>
          <motion.h1 {...entrance(.16)}>Cultivate smarter.<br/><em>Grow further.</em></motion.h1>
          <motion.p className="hero-copy" {...entrance(.28)}>Manage your farms, fields and seasons in one place. Spend less time piecing records together and more time in the field.</motion.p>
          <motion.div className="hero-actions" {...entrance(.4)}><Link className="ap-button ap-lime" to="/register">Get started <ArrowUpRight size={18}/></Link><a className="ap-button ap-outline" href="#platform">Explore the platform <ArrowDownRight size={17}/></a></motion.div>
        </div>
        <div className="landing-frame hero-bottom"><a href="#intro"><ArrowDown size={15}/> Scroll to explore</a></div>
      </section>
      <section id="intro" className="landing-frame intro section-space">
        <span className="eyebrow section-label"><Sprout size={17}/> THE AGRIPAK PLATFORM</span>
        <div data-reveal><h2>A clearer view of <em>every acre.</em></h2><p>AgriPak brings precision agriculture to Pakistani farms. See who’s working where, what’s growing, and what needs attention across the season.</p></div>
      </section>
      <section id="platform" className="landing-frame management section-space">
        <div className="management-photo" data-mask><img src={img(3)} alt="Green crop rows in a cultivated field" loading="lazy" decoding="async" data-parallax/></div>
        <div className="management-body" data-reveal>
          <span className="eyebrow section-label"><Layers3 size={17}/> FARM MANAGEMENT</span>
          <h2>From the field to <em>the full picture.</em></h2>
          <p>Keep teams, fields and seasonal plans organized by farm. Give owners, managers and workers access that matches their responsibilities.</p>
          <Link className="editorial-link" to="/dashboard/fields">Open Field Management <ArrowRight size={17}/></Link>
          <img src={img(4)} alt="Farmer tending a flooded field" loading="lazy" decoding="async" data-mask/>
        </div>
      </section>
      <section id="features" className="features section-space"><div className="landing-frame">
        <div data-reveal className="section-title"><span className="eyebrow section-label"><Leaf size={16}/> PLATFORM CAPABILITIES</span>
          <h2>Plan the work. <em>Follow the season.</em></h2>
          <p>See what AgriPak is building for growers, from seasonal planning to crop intelligence.</p></div>
        <div className="cap-grid">{capabilities.map(({title,desc,asset,icon:Icon,span,alt,to}) => {
          const content = <>{asset && <img src={img(asset)} alt={alt} loading="lazy" decoding="async"/>}<div><Icon size={21}/><h3>{title}</h3><p>{desc}</p></div>{to && <ArrowUpRight className="cap-arrow" size={24}/>}</>;
          const className = `cap ${span} ${asset ? 'photo' : ''}`;
          return to ? (to.startsWith('/') ? <Link key={title} className={className} to={to}>{content}</Link>
            : <a key={title} className={className} href={to}>{content}</a>)
            : <article key={title} className={`cap ${span} ${asset ? 'photo' : ''}`}>{content}</article>;
        })}</div>
      </div></section>
      <section id="vision" className="vision section-space"><div className="landing-frame vision-layout">
        <div data-reveal><span className="eyebrow"><Map size={17}/> FARM VISION</span><h2>See your fields <em>in context.</em></h2>
          <p>Draw boundaries, measure acreage and view field details on an interactive map.</p>
          <Link to="/dashboard/farm-vision" className="editorial-link">Open Farm Vision <ArrowRight size={17}/></Link></div>
        <FieldMap/>
      </div></section>
      <section id="intelligence" className="landing-frame intelligence section-space">
        <div className="scan-visual" data-mask><img src={img(1)} alt="Leaf texture illustrating a future crop image scan" loading="lazy"/><span className="scan-frame"><i/></span><span className="scan-caption"><ScanLine size={16}/> SCAN VISUALIZATION</span></div>
        <div data-reveal><span className="eyebrow section-label"><ScanLine size={17}/> AI INTELLIGENCE · FEATURE PREVIEW</span><h2>Look closer. <em>Plan ahead.</em></h2>
          <p>AgriPak plans to use crop photographs to help classify visible disease symptoms and field inputs to support yield estimation.</p>
          <p className="preview-note">Illustration only. AI analysis and predictions are unavailable in this release.</p></div>
      </section>
      <section className="closing"><div className="landing-frame closing-content" data-reveal><span className="eyebrow"><Sprout size={17}/> GET STARTED</span>
        <h2>Give your farm <em>room to grow.</em></h2><div className="hero-actions"><Link className="ap-button ap-lime" to="/register">Create an account <ArrowUpRight size={17}/></Link><Link className="ap-button ap-outline" to="/login">Sign in <ArrowRight size={17}/></Link></div>
      </div></section>
    </main>
    <footer className="landing-footer"><div className="landing-frame"><Brand/><p>Precision agriculture and farm operations for Pakistan.</p><nav aria-label="Footer"><a href="#platform">Platform</a><a href="#vision">Farm Vision</a><Link to="/login">Sign in</Link></nav></div></footer>
  </div>;
}
