// Owned imagery copied from the approved Atelier store preview build.
// Products reference these by image key, so admin can swap a product's photo
// between the store's image set without touching code.
import cap1 from "./assets/cap1.jpg";
import cap2 from "./assets/cap2.jpg";
import cargo1 from "./assets/cargo1.jpg";
import cargo2 from "./assets/cargo2.jpg";
import coat1 from "./assets/coat1.jpg";
import coat2 from "./assets/coat2.jpg";
import group1 from "./assets/group1.jpg";
import group2 from "./assets/group2.jpg";
import heroVideo from "./assets/hero.mp4";
import hoodie1 from "./assets/hoodie1.jpg";
import hoodie2 from "./assets/hoodie2.jpg";
import jacket1 from "./assets/jacket1.jpg";
import jacket2 from "./assets/jacket2.jpg";
import knit1 from "./assets/knit1.jpg";
import knit2 from "./assets/knit2.jpg";
import review1 from "./assets/review1.jpg";
import review2 from "./assets/review2.jpg";
import review3 from "./assets/review3.jpg";
import staff1 from "./assets/staff1.jpg";
import store1 from "./assets/store1.jpg";
import store2 from "./assets/store2.jpg";
import store3 from "./assets/store3.jpg";
import store4 from "./assets/store4.jpg";
import tee1 from "./assets/tee1.jpg";
import tee2 from "./assets/tee2.jpg";
import women1 from "./assets/women1.jpg";
import women2 from "./assets/women2.jpg";

export const IMAGES: Record<string, string> = {
  cap1, cap2, cargo1, cargo2, coat1, coat2, group1, group2,
  hoodie1, hoodie2, jacket1, jacket2, knit1, knit2,
  review1, review2, review3, staff1,
  store1, store2, store3, store4, tee1, tee2, women1, women2,
};

export const IMAGE_KEYS = Object.keys(IMAGES).sort();
export const HERO_VIDEO = heroVideo;
export const img = (key: string): string | undefined => IMAGES[key];
