import App from '../page';
import { pageMetadata } from '../../lib/seo';

export const metadata = pageMetadata('/settings');

export default function SettingsRoute() {
  return <App />;
}
