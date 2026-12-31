import App from '../page';
import { pageMetadata } from '../../lib/seo';

export const metadata = pageMetadata('/analytics');

export default function AnalyticsRoute() {
  return <App />;
}
