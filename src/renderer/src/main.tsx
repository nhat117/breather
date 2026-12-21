import { createRoot } from 'react-dom/client'
import './styles.css'
import { Panel } from './views/Panel'
import { Break } from './views/Break'
import { HeadsUp } from './views/HeadsUp'
import { SettingsView } from './views/Settings'

const route = location.hash.replace(/^#/, '') || '/panel'
const views: Record<string, () => React.JSX.Element | null> = {
  '/panel': Panel,
  '/break': () => <Break primary />,
  '/break-secondary': () => <Break primary={false} />,
  '/headsup': HeadsUp,
  '/settings': SettingsView
}
document.body.dataset.route = route.slice(1)
const View = views[route] ?? Panel
createRoot(document.getElementById('root')!).render(<View />)
