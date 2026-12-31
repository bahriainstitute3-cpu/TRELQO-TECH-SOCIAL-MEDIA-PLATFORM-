import App from '../page';
import { pageMetadata } from '../../lib/seo';

export const metadata = pageMetadata('/drafts');

export default function DraftsRoute() {
  return <App />;
}
