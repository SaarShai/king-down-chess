import './Landscape.css';

/** Match-only scenery. Keep the play surface and its input independent of the download. */
export function loadPaving(ready: (image: HTMLImageElement) => void): void {
  const image = new Image();
  image.onload = () => ready(image);
  image.src = '/ui/papercraft/landing.webp';
}
