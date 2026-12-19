import { useState } from 'react'
import { AccountsView, ComposeView, MediaView, PostsView, SettingsView } from './views'

type Tab = 'compose' | 'queue' | 'media' | 'accounts' | 'settings'

const TABS: { id: Tab; label: string }[] = [
  { id: 'compose', label: 'Compose' },
  { id: 'queue', label: 'Queue' },
  { id: 'media', label: 'Media' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'settings', label: 'Settings' }
]

export function App() {
  const [tab, setTab] = useState<Tab>('compose')
  const [editingPostId, setEditingPostId] = useState<number | null>(null)

  const openPost = (id: number) => {
    setEditingPostId(id)
    setTab('compose')
  }

  return (
    <div className="shell">
      <nav className="sidebar">
        <div className="brand">SocialHub</div>
        {TABS.map((t) => (
          <button
            key={t.id}
            className={tab === t.id ? 'nav active' : 'nav'}
            onClick={() => {
              if (t.id !== 'compose') setEditingPostId(null)
              setTab(t.id)
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main className="content">
        {tab === 'compose' && (
          <ComposeView
            key={editingPostId ?? 'new'}
            postId={editingPostId}
            onSaved={() => {
              setEditingPostId(null)
              setTab('queue')
            }}
          />
        )}
        {tab === 'queue' && <PostsView onEdit={openPost} />}
        {tab === 'media' && <MediaView />}
        {tab === 'accounts' && <AccountsView />}
        {tab === 'settings' && <SettingsView />}
      </main>
    </div>
  )
}
