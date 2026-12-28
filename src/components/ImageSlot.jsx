// Reserved-size image slot for the landing page.
// Empty `src` shows a labelled placeholder with the recommended size;
// a filled path renders the image. The box always keeps the same
// aspect ratio, so the page never shifts when images are added.
// variant: 'hero' (16:9, cover) | 'screenshot' (9:16, max 280px, contain)
//          | 'standard' (4:3, cover)
export default function ImageSlot({ image, variant = 'standard', className = '' }) {
  const { src, alt, recommendedSize } = image ?? {};
  const classes = `image-slot image-slot--${variant} ${className}`.trim();

  if (src) {
    return (
      <div className={classes}>
        <img
          className="image-slot__img"
          src={src}
          alt={alt || ''}
          loading={variant === 'hero' ? 'eager' : 'lazy'}
          decoding="async"
        />
      </div>
    );
  }

  return (
    <div className={classes} role="img" aria-label={alt || 'Image placeholder'}>
      <span className="image-slot__placeholder">
        <span className="image-slot__label">{alt || 'Image'}</span>
        {recommendedSize ? (
          <span className="image-slot__size">Recommended size: {recommendedSize}px</span>
        ) : null}
      </span>
    </div>
  );
}
