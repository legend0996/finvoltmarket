import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { LayoutDashboard, Link2, Megaphone, UserRound, Users, BarChart3, MessageSquareText, LogOut, Menu, X, Settings, ContactRound, Image, Captions, Wallet } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '../AuthContext'

export default function Layout({ admin = false }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const links = admin ? [
    ['/admin', 'Overview', BarChart3], ['/admin/users', 'Users', Users], ['/admin/campaigns', 'Campaigns', MessageSquareText], ['/admin/billing', 'Billing & rewards', Wallet]
  ] : [
    ['/app', 'Overview', LayoutDashboard], ['/app/link', 'Link WhatsApp', Link2], ['/app/composer', 'New Post', Megaphone], ['/app/campaigns', 'Campaigns', MessageSquareText], ['/app/audience', 'Audience', ContactRound], ['/app/wallet', 'Wallet & tokens', Wallet], ['/app/photos', 'Photo library', Image], ['/app/captions', 'Captions library', Captions], ['/app/settings', 'Settings', Settings], ['/app/profile', 'Profile', UserRound]
  ]
  const signOut = () => { logout(); navigate('/login') }

  return <div className="app-shell">
    <aside className={`sidebar ${open ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark">F</div><div><strong>Finvolt</strong><span>Marketplace</span></div></div>
      <button className="sidebar-close" onClick={() => setOpen(false)} aria-label="Close menu"><X size={20} /></button>
      <nav>{links.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/app' || to === '/admin'} onClick={() => setOpen(false)}><Icon size={18}/><span>{label}</span></NavLink>)}</nav>
      <button className="logout-button" onClick={signOut}><LogOut size={18}/><span>Sign out</span></button>
    </aside>
    {open && <button className="sidebar-backdrop" aria-label="Close menu" onClick={() => setOpen(false)} />}
    <main className="main-area">
      <header className="topbar"><button className="menu-button" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={22}/></button><div className="topbar-user"><span>{admin ? 'Admin console' : 'Client workspace'}</span><div className="avatar">{user?.username?.[0]?.toUpperCase() || 'U'}</div></div></header>
      <div className="page-content"><Outlet /></div>
    </main>
  </div>
}
