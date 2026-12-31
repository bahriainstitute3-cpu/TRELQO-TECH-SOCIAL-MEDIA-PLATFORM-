import App from '../page';
import { pageMetadata } from '../../lib/seo';

export const metadata = pageMetadata('/messages');

export default function MessagesRoute() {
  return <App />;
}
