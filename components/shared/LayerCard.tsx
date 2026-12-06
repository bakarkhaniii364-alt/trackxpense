import React from 'react';
import { LayerCard as KumoLayerCard } from '@cloudflare/kumo/components/layer-card';

type KumoLayerCardType = typeof KumoLayerCard;

const LayerCardRoot = React.forwardRef<HTMLDivElement, React.ComponentProps<KumoLayerCardType>>(
  ({ className = '', ...props }, ref) => (
    <KumoLayerCard
      ref={ref}
      className={`flex flex-col w-full max-w-full overflow-hidden ${className}`.trim()}
      {...props}
    />
  )
);
LayerCardRoot.displayName = 'LayerCard';

const LayerCardPrimary = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<KumoLayerCardType['Primary']>
>(({ className = '', ...props }, ref) => (
  <KumoLayerCard.Primary
    ref={ref}
    className={`flex-1 ${className}`.trim()}
    {...props}
  />
));
LayerCardPrimary.displayName = 'LayerCard.Primary';

export const LayerCard = Object.assign(LayerCardRoot, {
  Primary: LayerCardPrimary,
  Secondary: KumoLayerCard.Secondary
});

export default LayerCard;
