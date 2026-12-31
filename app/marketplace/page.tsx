import App from '../page';
import { pageMetadata } from '../../lib/seo';

export const metadata = pageMetadata('/marketplace');

export default function MarketplaceRoute() {
  return <App />;
}
