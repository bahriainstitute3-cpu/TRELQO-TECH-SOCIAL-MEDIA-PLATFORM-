import App from '../page';
import { pageMetadata } from '../../lib/seo';

export const metadata = pageMetadata('/profile');

export default function ProfileRoute() {
  return <App />;
}
