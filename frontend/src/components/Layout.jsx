import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Captions,
  ContactRound,
  Image,
  LayoutDashboard,
  Link2,
  LogOut,
  Megaphone,
  Menu,
  MessageSquareText,
  Settings,
  UserRound,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '../AuthContext'

const clientGroups = [
  {
    label: 'Workspace',
    links: [
      ['/app', 'Overview', LayoutDashboard, true],
      ['/app/link', 'Link WhatsApp', Link2],
    ],
  },
  {
    label: 'Campaign tools',
    links: [
      ['/app/composer', 'New Post', Megaphone],
      ['/app/campaigns', 'Campaigns', MessageSquareText],
      ['/app/audience', 'Audience', ContactRound],
    ],
  },
  {
    label: 'Libraries',
    links: [
      ['/app/photos', 'Photo library', Image],
      ['/app/captions', 'Captions library', Captions],
    ],
  },
  {
    label: 'Account',
    links: [
      ['/app/wallet', 'Wallet & tokens', Wallet],
      ['/app/settings', 'Settings', Settings],
      ['/app/profile', 'Profile', UserRound],
    ],
  },
]

const adminGroups = [
  {
    label: 'Workspace',
    links: [['/admin', 'Overview', BarChart3, true]],
  },
  {
    label: 'Campaign tools',
    links: [['/admin/campaigns', 'Campaign monitor', MessageSquareText]],
  },
  {
    label: 'Administration',
    links: [
      ['/admin/users', 'Users', Users],
      ['/admin/billing', 'Billing & rewards', Wallet],
    ],
  },
]

const adminTitles = {
  '/admin': 'Platform overview',
  '/admin/users': 'User management',
  '/admin/campaigns': 'Campaign monitor',
  '/admin/billing': 'Billing & rewards',
}

const clientTitles = {
  '/app': 'Workspace overview',
  '/app/link': 'WhatsApp connection',
  '/app/composer': 'Campaign composer',
  '/app/campaigns': 'Campaigns',
  '/app/audience': 'Audience',
  '/app/targeting': 'Audience',
  '/app/wallet': 'Wallet & tokens',
  '/app/photos': 'Photo library',
  '/app/captions': 'Captions library',
  '/app/settings': 'Campaign settings',
  '/app/profile': 'Profile',
}

export default function Layout({ admin = false }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const groups = admin ? adminGroups : clientGroups
  const titles = admin ? adminTitles : clientTitles
  const currentTitle = titles[location.pathname] || (admin ? 'Administration' : 'Workspace')
  const displayName = user?.username || 'User'
  const roleLabel = admin ? 'Administrator' : 'Business account'

  const signOut = () => {
    logout()
    navigate('/login')
  }

  return (
    <div className="app-shell">
      <aside
        id="app-sidebar"
        className={`sidebar ${open ? 'sidebar-open' : ''}`}
        aria-label={admin ? 'Administration navigation' : 'Client navigation'}
      >
        <div className="brand">
          <span className="finvolt-mark" aria-hidden="true"><i /><i /></span>
          <span className="brand-words">
            <strong>Finvolt</strong>
            <span>Marketplace</span>
          </span>
        </div>
        <button className="sidebar-close" onClick={() => setOpen(false)} aria-label="Close menu">
          <X size={20} />
        </button>
        <nav className="nav-groups">
          {groups.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.links.map(([to, label, Icon, end]) => (
                <NavLink
                  key={to}
                  to={to}
                  end={Boolean(end)}
                  className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                  onClick={() => setOpen(false)}
                >
                  <span className="nav-icon"><Icon size={18} /></span>
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="sidebar-footer-label">Signed in as</span>
          <strong>{displayName}</strong>
          <span className="role-chip">{roleLabel}</span>
        </div>
        <button className="logout-button" onClick={signOut}>
          <LogOut size={18} />
          <span>Sign out</span>
        </button>
      </aside>
      {open && (
        <button
          className="sidebar-backdrop"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        />
      )}
      <main className="main-area">
        <header className="topbar">
          <button
            className="menu-button"
            onClick={() => setOpen(!open)}
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-controls="app-sidebar"
            aria-expanded={open}
          >
            {open ? <X size={20} /> : <Menu size={22} />}
          </button>
          <div className="topbar-context">
            <span>{admin ? 'Admin console' : 'Client workspace'}</span>
            <strong>{currentTitle}</strong>
          </div>
          <div className="topbar-user">
            <span className="topbar-role">{roleLabel}</span>
            <div className="avatar" aria-hidden="true">{displayName[0]?.toUpperCase() || 'U'}</div>
          </div>
        </header>
        <div className="page-content">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
