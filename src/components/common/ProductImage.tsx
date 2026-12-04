import React, { useEffect, useState } from 'react';
import { MajalMark } from '../brand/MajalMark';
import { ProductArt } from './ProductArt';
import { isHouseIllustration } from '../../lib/productImage';

interface ProductImageProps {
  src?: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  fetchPriority?: 'high' | 'low' | 'auto';
  markSize?: number;
  /** Product identity for the house art shown when there is no approved photograph. */
  art?: { name: string; category?: string };
}

/**
 * Product photo with a branded fallback. A missing or broken image used to leave a dark
 * hole (or the browser's broken-image glyph) inside a warm cream page; the plate below is
 * a soft gold gradient with the mark as a watermark, so an unphotographed product still
 * reads as a deliberate surface in light, dark and contrast themes alike.
 */
export const ProductImage: React.FC<ProductImageProps> = ({ src, alt, className = '', loading, fetchPriority, markSize = 56, art }) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // A new source deserves a fresh attempt; a failure belongs to the previous one.
  useEffect(() => { setFailed(false); setLoaded(false); }, [src]);
  if (art && (failed || isHouseIllustration(src))) {
    return <ProductArt name={art.name} category={art.category} label={alt} className={className} />;
  }
  if (!src || failed) {
    return (
      <div role="img" aria-label={alt} className={`majal-plate grid place-items-center overflow-hidden ${className}`}>
        <span aria-hidden="true" className="opacity-45"><MajalMark size={markSize} tone="ink" /></span>
      </div>
    );
  }
  // While the picture travels, the element itself shows the brand plate with a soft shimmer; once decoded
  // it eases in. Images already in cache fire onLoad immediately, so nothing flickers on revisit.
  return (
    <img
      src={src} alt={alt} loading={loading} decoding="async" fetchPriority={fetchPriority}
      ref={node => { if (node?.complete && node.naturalWidth > 0 && !loaded) setLoaded(true); }}
      onLoad={() => setLoaded(true)} onError={() => setFailed(true)}
      className={`${className} ${loaded ? 'majal-img-in' : 'majal-img-loading'}`}
    />
  );
};
