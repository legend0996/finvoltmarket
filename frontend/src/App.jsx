import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './AuthContext'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import { LoginPage, RegisterPage, ForgotPasswordPage } from './pages/AuthPages'
import { ClientOverview, ProfilePage, SettingsPage } from './pages/ClientPages'
import TargetingPage from './pages/TargetingPage.jsx'
import CampaignComposer from './pages/CampaignComposer.jsx'
import CampaignsPage from './pages/CampaignsPage.jsx'
import { AdminOverview, AdminUsers } from './pages/AdminPages'
import AdminCampaigns from './pages/AdminCampaignsPage.jsx'
import { PhotoLibraryPage, CaptionsLibraryPage } from './pages/LibraryPages'
import WhatsAppLinkPage from './pages/WhatsAppLinkPage'
import WalletPage from './pages/WalletPage.jsx'
import AdminBillingPage from './pages/AdminBillingPage.jsx'
import './App.css'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<ClientOverview />} />
            <Route path="link" element={<WhatsAppLinkPage />} />
            <Route path="composer" element={<CampaignComposer />} />
            <Route path="campaigns" element={<CampaignsPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="targeting" element={<TargetingPage />} />
            <Route path="audience" element={<TargetingPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="wallet" element={<WalletPage />} />
            <Route path="photos" element={<PhotoLibraryPage />} />
            <Route path="captions" element={<CaptionsLibraryPage />} />
          </Route>
          <Route
            path="/admin"
            element={
              <ProtectedRoute admin>
                <Layout admin />
              </ProtectedRoute>
            }
          >
            <Route index element={<AdminOverview />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="campaigns" element={<AdminCampaigns />} />
            <Route path="billing" element={<AdminBillingPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
