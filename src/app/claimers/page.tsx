import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/AppShell';
import { ClaimersStudy } from '@/components/claimers/ClaimersStudy';
import { ClaimersSummary } from '@/types/claimers';
import summary from '@/data/claimers.json';

export const metadata: Metadata = {
  title: 'HEX claimers study',
  description: 'What the wallets that claimed free HEX with Bitcoin hold today, next to HEX’s market cap.',
};

export default function ClaimersPage() {
  return (
    <>
      <PageHeader title="HEX claimers study" subtitle="What the wallets that claimed free HEX with Bitcoin hold today" />
      <ClaimersStudy data={summary as ClaimersSummary} />
    </>
  );
}
