import { revalidateTag } from 'next/cache';

/** Call after the write commits. Expiry, moderation and privacy changes must take effect on the next request. */
export function invalidateListings(collection: 'jobs' | 'companies' | 'reviews') {
  revalidateTag(`public-${collection}`, { expire: 0 });
}
