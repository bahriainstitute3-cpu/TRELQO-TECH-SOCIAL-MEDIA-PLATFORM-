import App from '../page';
import { pageMetadata } from '../../lib/seo';

export const metadata = pageMetadata('/leaderboard');

export default function LeaderboardRoute() {
  return <App />;
}
