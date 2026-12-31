import App from '../page';
import { pageMetadata } from '../../lib/seo';

export const metadata = pageMetadata('/jobs');

export default function JobsRoute() {
  return <App />;
}
