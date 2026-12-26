import {
  Gift, Blocks, Puzzle, Car, Rabbit, Bot,
  Tv, Gamepad2, Popcorn, Clapperboard, Headphones, Joystick,
  IceCreamBowl, Cookie, CakeSlice, Pizza, Cherry, CupSoda,
  BookOpen, Library, PencilRuler, Globe, Microscope, NotebookPen,
  Palette, Scissors, Origami, Music, Camera, Paintbrush,
  Trophy, Bike, Volleyball, Waves, Footprints, Goal,
  Tent, Trees, MountainSnow, Compass, Binoculars, Backpack,
  HeartHandshake, ChefHat, Dices, Guitar, Dog, Sofa,
  Crown, KeyRound, Utensils, AlarmClock, Moon, Star,
  Ticket, FerrisWheel, Plane, TrainFront, Rocket, Landmark,
  type LucideIcon,
} from "lucide-react";
import { groupForIcon } from "./rewardCatalog";

// Keep the import list static so only these illustrations enter the bundle.
const symbols: Record<string, LucideIcon> = {
  Gift, Blocks, Puzzle, Car, Rabbit, Bot,
  Tv, Gamepad2, Popcorn, Clapperboard, Headphones, Joystick,
  IceCreamBowl, Cookie, CakeSlice, Pizza, Cherry, CupSoda,
  BookOpen, Library, PencilRuler, Globe, Microscope, NotebookPen,
  Palette, Scissors, Origami, Music, Camera, Paintbrush,
  Trophy, Bike, Volleyball, Waves, Footprints, Goal,
  Tent, Trees, MountainSnow, Compass, Binoculars, Backpack,
  HeartHandshake, ChefHat, Dices, Guitar, Dog, Sofa,
  Crown, KeyRound, Utensils, AlarmClock, Moon, Star,
  Ticket, FerrisWheel, Plane, TrainFront, Rocket, Landmark,
};

export function RewardIcon({ name, size = 44 }: { name?: string; size?: number }) {
  const { color, soft } = groupForIcon(name);
  const Icon = name && Object.hasOwn(symbols, name) ? symbols[name] : Gift;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="25" r="21" fill={color} opacity=".16" />
      <circle cx="24" cy="23" r="21" fill={soft} stroke="white" strokeWidth="2" />
      <Icon x="10" y="9" size={28} color={color} fill="white" fillOpacity=".68" strokeWidth={1.9} />
      {size >= 36 && <>
        <path fill="#ffba30" stroke="white" strokeWidth="1.1" strokeLinejoin="round"
          d="M40 1q.7 6 6 7-5.3 1-6 7-1-6-6-7 5-1 6-7Z" />
        <circle cx="6" cy="35" r="2.6" fill={color} stroke="white" strokeWidth="1.2" />
      </>}
    </svg>
  );
}
