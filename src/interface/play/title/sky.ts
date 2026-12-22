import skyUrl from './valley-sky.webp';
import './light.css';

/** Cut along the painted contours, preserving the original pixels inside the outlines.
 * Each king occupies a third of the picture horizontally and two thirds vertically.
 * The paths use a 960 × 1280 tracing of that section, including the crown and pennons. */
const clips = {
  ivory: `M0 377L33 389Q18 318 43 263Q58 297 108 326Q192 383 279 398L214 297
    Q229 311 277 317L283 288 278 152 282 139 280 117 293 127
    L292 143 299 144 299 156Q287 179 307 208L318 211 315 162 329 197 328 204
    Q373 191 369 128L354 134 350 124 357 112 369 115 369 96 362 95 373 73 386 88 381 91
    L383 110 396 106 405 115 402 128 387 123Q391 161 410 168L419 157 420 170 433 171
    L437 154 446 172Q479 168 472 80L464 63 458 72 451 72 435 46 451 31Q461 45 477 46
    L465 21 481 4 501 34 496 37Q492 68 515 58L528 83 516 98 503 86Q512 152 533 182
    L533 166 539 191 545 195 546 165 539 154 546 148 545 132 553 124 561 150 564 167
    L570 222 574 189 586 293Q601 336 574 343L573 455 613 482Q622 485 611 506Q590 548 609 579
    Q636 601 662 636Q677 617 667 594Q707 633 708 701L718 667Q732 701 726 745L736 730
    Q740 766 725 795L742 786Q739 818 720 834L731 844Q729 863 714 877Q724 1017 896 1207
    L960 1280H0Z`,
  onyx: `M960 236Q941 257 891 256Q822 251 785 305L764 324 754 307 760 301 756 270
    L740 161 728 221 720 224 719 188 714 221 698 154 683 209 673 197 665 148 654 195
    Q637 194 637 76L660 74 664 81 675 62 666 47 658 55 639 56 639 28 644 23 628 7 611 22
    L618 30 618 56 596 59 589 51 581 68 590 85 593 76 618 73Q614 202 597 201L589 152
    L582 188 571 141Q563 192 543 206L532 149 519 201 513 209Q500 181 493 111L478 212
    L468 179 466 226 456 181 454 235 449 225 454 284Q430 312 422 337L381 401
    Q412 391 429 399L422 424Q461 537 443 584L495 550 502 575Q425 625 374 581
    Q306 604 260 700Q252 735 217 739Q139 764 126 862Q138 796 202 791
    C191 831 119 854 128 961Q140 920 156 911Q151 952 172 980L142 1048 183 1007
    Q173 1092 119 1151L0 1216V1280H960Z`,
  ribbon: `M960 171Q922 129 863 164C784 208 698 132 854 74C711 96 717 193 815 194
    C919 148 965 209 906 258L894 277 960 245Z`,
  mantle: `M433 624Q318 595 416 488Q360 509 329 552Q315 582 253 593
    C170 614 153 697 235 722Q186 705 210 664Q260 647 260 700L245 747Q352 652 433 624Z`,
  edge: `M181 668Q151 612 253 593Q315 582 329 552Q360 509 416 488
    Q366 512 345 558L351 544Q340 577 264 598L233 607Q170 619 181 668Z
    M200 666Q248 636 260 693Q243 653 207 665Z`,
  plume: `M148 225Q140 271 223 347L284 396 428 513 360 493Q212 411 107 351L110 285
    L114 293Q119 258 148 225Z`,
  gilding: `M44 266Q56 337 418 512Q89 370 44 266Z M225 456Q420 529 538 675
    Q376 593 315 535L344 552Q270 526 225 456ZM321 332Q385 349 463 404L478 418
    Q420 383 321 332ZM438 680Q533 689 584 784Q484 748 438 680Z`,
  flame: `M509 606C541 512 574 532 611 451Q641 371 705 347Q649 388 629 453
    L662 396Q650 453 606 489L630 468Q575 502 541 553Z
    M260 1166Q453 1068 509 1045C534 935 741 955 763 818Q738 882 674 922
    L723 908Q580 950 527 1064Q451 1091 371 1145L402 1111Z
    M496 991Q580 919 762 869Q690 909 661 937Q647 911 496 991Z`,
  // The closest trees and rocks slide past the fixed aqueduct.
  cliffs: `M0 1220L37 1110 65 1160 81 1250 131 1270 179 1354 238 1358 298 1401
    L410 1448 457 1490 476 1400 517 1487 587 1522 631 1490 697 1595 838 1650
    L1136 1712 1545 1767 2196 1722 2357 1616 2450 1596 2525 1524 2590 1510
    L2642 1396 2708 1452 2778 1310 2820 1210 2880 1172V1920H0Z`,
} as const;

// Each moving plate needs a stable raster mask. Resolving an SVG clip in the
// moving DOM can drop the helmet for a frame as its transform changes.
function stencil(name: string, path: string) {
  const box = name === 'cliffs' ? '2880 1920' : '960 1280';
  const graphic = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box}" preserveAspectRatio="none"><path d="${path}"/></svg>`;
  const mask = new Image();
  mask.src = 'data:image/svg+xml,' + encodeURIComponent(graphic);
  return { name, mask };
}

export async function unveil(scene: HTMLElement) {
  // A warm sky cache can outrun the first download of the kings. Keep the
  // opening pose until its pixels are also available to the moving layers.
  const painting = new Image();
  painting.src = matchMedia('(max-width: 640px)').matches ? '/interface/dusk-phone.webp' : '/interface/dusk.webp';
  const sky = new Image();
  sky.alt = '';
  sky.decoding = 'async';
  sky.fetchPriority = 'low';
  sky.src = skyUrl;
  const shapes = Object.entries(clips).map(([name, path]) => stencil(name, path));
  await Promise.all([painting.decode(), sky.decode(), ...shapes.map(({ mask }) => mask.decode())]);
  if (!scene.isConnected || scene.closest('[data-parting]')) return;
  for (const { name, mask } of shapes) scene.style.setProperty('--' + name + '-mask', 'url("' + mask.src + '")');
  scene.querySelector('.valley-clouds')!.append(sky);
  scene.setAttribute('data-sky', '');
}
