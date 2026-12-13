import { Link, Route, Routes } from 'react-router';
import { lazy } from 'react';
import { AuthProvider } from './session';
import { AccountForm, VerifyEmail, ResendVerification } from '../pages/account-form';
import { AccountLayout, Unauthorized } from '../pages/account-layout';
import { ProtectedRoute, Dashboard, ModulePage, ProfilePage } from '../pages/workspace';
import { FarmManagement, FieldManagement } from '../farms/farm-pages';
import { CropsPage } from '../planning/crops-page';
import { SchedulePage } from '../planning/schedule-page';
import { RequestPage } from '../resources/request-page';
import { ResourcePage } from '../resources/resource-page';
const FarmVision = lazy(() => import('../farms/farm-vision'));
const HarvestPage = lazy(() => import('../finance/harvest-page'));
const FinancesPage = lazy(() => import('../finance/finances-page'));
const WeatherPage = lazy(() => import('../weather/weather-page'));
const CopilotPage = lazy(() => import('../copilot/copilot-views'));
const TeamPage = lazy(() => import('../pages/team-page'));

export default function AccountRoutes() {
  return <AuthProvider>
    <Routes>
      <Route element={<AccountLayout/>}>
        <Route path="/login" element={<AccountForm mode="login"/>}/>
        <Route path="/register" element={<AccountForm mode="register"/>}/>
        <Route path="/forgot-password" element={<AccountForm mode="forgot"/>}/>
        <Route path="/reset-password" element={<AccountForm mode="reset"/>}/>
        <Route path="/verify-email" element={<VerifyEmail/>}/>
        <Route path="/resend-verification" element={<ResendVerification/>}/>
        <Route path="/unauthorized" element={<Unauthorized/>}/>
        <Route path="*" element={<><h1>Page not found</h1><Link to="/">Return to AgriPak</Link></>}/>
      </Route>
      <Route element={<ProtectedRoute/>}>
        <Route path="/dashboard" element={<Dashboard/>}/>
        <Route path="/dashboard/farms" element={<FarmManagement/>}/>
        <Route path="/dashboard/fields" element={<FieldManagement/>}/>
        <Route path="/dashboard/farm-vision" element={<FarmVision/>}/>
        <Route path="/dashboard/crops" element={<CropsPage/>}/>
        <Route path="/dashboard/activity" element={<SchedulePage/>}/>
        <Route path="/dashboard/requests" element={<RequestPage/>}/>
        <Route path="/dashboard/equipment" element={<ResourcePage kind="equipment"/>}/>
        <Route path="/dashboard/workforce" element={<ResourcePage kind="workforce"/>}/>
        <Route path="/dashboard/inventory" element={<ResourcePage kind="inventory"/>}/>
        <Route path="/dashboard/harvest" element={<HarvestPage/>}/>
        <Route path="/dashboard/finances" element={<FinancesPage/>}/>
        <Route path="/dashboard/weather" element={<WeatherPage/>}/>
        <Route path="/dashboard/ai" element={<CopilotPage/>}/>
        <Route path="/dashboard/team" element={<TeamPage/>}/>
        <Route path="/dashboard/:module" element={<ModulePage/>}/>
        <Route path="/profile" element={<ProfilePage/>}/>
      </Route>
    </Routes>
  </AuthProvider>;
}
