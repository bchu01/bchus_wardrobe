import { BlobImage } from '../../components/BlobImage';
import { displayBlob, hasTransparentDisplay, type ImageId } from '../../core/models/clothing';
import { useStoredImage } from './hooks';
import styles from './Wardrobe.module.css';

interface ItemThumbnailProps {
  imageId: ImageId;
  alt: string;
  /** 'thumbnail' for grids; 'original' for detail views (falls back to the thumbnail if the original can't display). */
  variant?: 'thumbnail' | 'original';
}

export function ItemThumbnail({ imageId, alt, variant = 'thumbnail' }: ItemThumbnailProps) {
  const image = useStoredImage(imageId);

  if (image.status === 'loading') return <div className={styles.imagePlaceholder} aria-hidden="true" />;
  if (image.status === 'error' || !image.data) {
    return (
      <div className={styles.imageMissing} role="img" aria-label={`${alt} (photo unavailable)`}>
        Photo unavailable
      </div>
    );
  }

  const { thumbnail } = image.data;
  // Full-size display shows the cutout or manual crop when there is one; the original is kept untouched.
  const blob = variant === 'original' ? displayBlob(image.data) : thumbnail;
  return (
    <BlobImage
      key={variant}
      blob={blob}
      alt={alt}
      className={variant === 'original' ? styles.detailImage : styles.tileImage}
      decoding="async"
      data-cutout={hasTransparentDisplay(image.data) ? 'true' : undefined}
      onError={(event) => {
        // e.g. a HEIC original in a browser that cannot decode it: show the JPEG thumbnail instead.
        const img = event.currentTarget;
        if (variant === 'original' && img.dataset.fallback !== 'true') {
          img.dataset.fallback = 'true'; // only try once, so a broken thumbnail can't loop
          const fallback = URL.createObjectURL(thumbnail);
          img.onload = img.onerror = () => URL.revokeObjectURL(fallback);
          img.src = fallback;
        }
      }}
    />
  );
}
