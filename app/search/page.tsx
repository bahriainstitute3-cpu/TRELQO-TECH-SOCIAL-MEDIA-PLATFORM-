import App from '../page';
import { pageMetadata } from '../../lib/seo';

export const metadata = pageMetadata('/search');

export default function SearchRoute() {
  return <App />;
}
