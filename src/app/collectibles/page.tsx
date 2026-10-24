'use client';

import { usePortfolioContext } from '@/components/app/PortfolioProvider';
import { NoWallets, PageHeader } from '@/components/app/AppShell';
import { CollectiblesGallery } from '@/components/portfolio/CollectiblesGallery';
import { LanternLoader } from '@/components/ui/LanternLoader';

export default function CollectiblesPage() {
  const { wallets, assets, featuredArt, isLoading } = usePortfolioContext();
  const hasArt = assets.some((a) => a.type === 'nft' || a.type === 'ordinal');
  return (
    <>
      <PageHeader title="Collectibles" subtitle="NFTs and Ordinals by collection. Tick “In frame” to hang a piece on the dashboard." />
      {wallets.length === 0 ? <NoWallets what="your NFTs and Ordinals" /> : hasArt ? (
        <CollectiblesGallery
          assets={assets}
          isFeatured={featuredArt.isFeatured}
          onFeaturedChange={featuredArt.setFeatured}
          onResetFeatured={featuredArt.reset}
          featuredCustomized={featuredArt.customized}
        />
      ) : (
        isLoading ? <LanternLoader size={72} label="Hanging your collection…" className="min-h-[40vh]" /> : <p className="text-muted">No NFTs or Ordinals in these wallets.</p>
      )}
    </>
  );
}
