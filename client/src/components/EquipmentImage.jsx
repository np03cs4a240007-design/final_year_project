// Fixed 4:3 frame for listing photos so catalogue rows line up, with a quiet
// placeholder when a listing has no photo.
export default function EquipmentImage({ src, alt = '', className = '', muted = false }) {
  return (
    <div className={`relative aspect-[4/3] overflow-hidden bg-forest-tint ${className}`}>
      {src ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className={`h-full w-full object-cover ${muted ? 'opacity-50 grayscale' : ''}`}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xs text-sage">No photo yet</div>
      )}
    </div>
  );
}
