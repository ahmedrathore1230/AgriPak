import { Boxes, CalendarDays, ClipboardList, CloudSun, LandPlot, LayoutGrid, Map, ScanLine, Settings, Sprout, Tractor, UsersRound, Wallet, Wheat } from 'lucide-react';

export const modules = [
  { key: 'harvest', title: 'Harvest & Production', description: 'Review harvest records and production totals when reporting is available.', icon: Wheat },
  { key: 'finances', title: 'Finances', description: 'Review financial records when farm accounting becomes available.', icon: Wallet },
  { key: 'weather', title: 'Weather', description: 'See local conditions and forecasts when the weather integration becomes available.', icon: CloudSun },
  { key: 'ai', title: 'AI Crop Intelligence', description: 'Explore planned crop disease classification and yield estimation.', icon: ScanLine, preview: '/#intelligence' },
];

export const sidebarLinks = [
  { to: '/dashboard', title: 'Overview', icon: LayoutGrid, end: true },
  { to: '/dashboard/farms', title: 'Farm Management', icon: LandPlot, end: true },
  { to: '/dashboard/fields', title: 'Field Management', icon: Sprout, end: true },
  { to: '/dashboard/farm-vision', title: 'Farm Vision', icon: Map, end: true },
  { to: '/dashboard/crops', title: 'Crops & Seasons', icon: Sprout, end: true },
  { to: '/dashboard/activity', title: 'Activity Scheduler', icon: CalendarDays, end: true },
  { to: '/dashboard/requests', title: 'Request Form', icon: ClipboardList, end: true },
  { to: '/dashboard/equipment', title: 'Equipment Management', icon: Tractor, end: true },
  { to: '/dashboard/workforce', title: 'Workforce Management', icon: UsersRound, end: true },
  { to: '/dashboard/inventory', title: 'Inventory Management', icon: Boxes, end: true },
  ...modules.map(item => ({ to: '/dashboard/' + item.key, title: item.title, icon: item.icon, end: true })),
  { to: '/dashboard/team', title: 'Team Management', icon: UsersRound, end: true },
  { to: '/profile', title: 'Profile & Settings', icon: Settings, end: true },
];
