export type RewardGroup = {
  name: string;
  color: string;
  soft: string;
  icons: { name: string; label: string }[];
  templates: { title: string; pointsCost: number; icon: string; description?: string }[];
};

// Templates are suggestions for parents, never seeded into a family's collection.
export const rewardGroups: RewardGroup[] = [
  {
    name: "玩具礼物", color: "#9d3284", soft: "#fbe4f1",
    icons: [
      { name: "Gift", label: "礼物" }, { name: "Blocks", label: "积木" }, { name: "Puzzle", label: "拼图" },
      { name: "Car", label: "小汽车" }, { name: "Rabbit", label: "小兔" }, { name: "Bot", label: "机器人" },
    ],
    templates: [
      { title: "挑一盒小积木", pointsCost: 80, icon: "Blocks", description: "选一个小套装，拼好后摆进展示角。" },
      { title: "一起拼一幅拼图", pointsCost: 30, icon: "Puzzle", description: "自己选图案，和家人一起完成。" },
    ],
  },
  {
    name: "动画游戏", color: "#5741ac", soft: "#ede8ff",
    icons: [
      { name: "Tv", label: "动画" }, { name: "Gamepad2", label: "游戏" }, { name: "Popcorn", label: "电影" },
      { name: "Clapperboard", label: "短片" }, { name: "Headphones", label: "耳机" }, { name: "Joystick", label: "摇杆" },
    ],
    templates: [
      { title: "自选一集动画片", pointsCost: 20, icon: "Tv", description: "选好喜欢的一集，和家人约好观看时间。" },
      { title: "周末游戏 20 分钟", pointsCost: 35, icon: "Gamepad2", description: "从家里约定的游戏中挑一个。" },
    ],
  },
  {
    name: "美食零嘴", color: "#9b4112", soft: "#ffead0",
    icons: [
      { name: "IceCreamBowl", label: "冰淇淋" }, { name: "Cookie", label: "饼干" }, { name: "CakeSlice", label: "蛋糕" },
      { name: "Pizza", label: "披萨" }, { name: "Cherry", label: "水果" }, { name: "CupSoda", label: "饮品" },
    ],
    templates: [
      { title: "选一份小点心", pointsCost: 25, icon: "Cookie", description: "下午茶的口味由你挑。" },
      { title: "自制水果冰淇淋", pointsCost: 45, icon: "IceCreamBowl", description: "选两种喜欢的水果做配料。" },
    ],
  },
  {
    name: "阅读学习", color: "#1d509e", soft: "#deedff",
    icons: [
      { name: "BookOpen", label: "阅读" }, { name: "Library", label: "图书馆" }, { name: "PencilRuler", label: "文具" },
      { name: "Globe", label: "地球仪" }, { name: "Microscope", label: "显微镜" }, { name: "NotebookPen", label: "笔记本" },
    ],
    templates: [
      { title: "去图书馆选书", pointsCost: 25, icon: "Library", description: "在书架间找一本从没读过的书。" },
      { title: "挑一套喜欢的文具", pointsCost: 60, icon: "PencilRuler", description: "在约定预算内选一套新文具。" },
    ],
  },
  {
    name: "创意手作", color: "#9e3243", soft: "#ffe1e6",
    icons: [
      { name: "Palette", label: "画画" }, { name: "Scissors", label: "剪纸" }, { name: "Origami", label: "折纸" },
      { name: "Music", label: "音乐" }, { name: "Camera", label: "摄影" }, { name: "Paintbrush", label: "涂色" },
    ],
    templates: [
      { title: "彩纸变身工坊", pointsCost: 15, icon: "Origami", description: "选一个想学的折纸造型，和家人一起折。" },
      { title: "当一天小摄影师", pointsCost: 30, icon: "Camera", description: "用相机记录三件有趣的小事。" },
    ],
  },
  {
    name: "运动健身", color: "#146c55", soft: "#cdf6e8",
    icons: [
      { name: "Trophy", label: "挑战" }, { name: "Bike", label: "骑车" }, { name: "Volleyball", label: "排球" },
      { name: "Waves", label: "游泳" }, { name: "Footprints", label: "散步" }, { name: "Goal", label: "球门" },
    ],
    templates: [
      { title: "一起骑车兜风", pointsCost: 35, icon: "Bike", description: "选一条熟悉的路线，和家人一起骑。" },
      { title: "家庭射门挑战赛", pointsCost: 20, icon: "Goal", description: "轮流守门和射门，每人五次机会。" },
    ],
  },
  {
    name: "户外探索", color: "#396327", soft: "#e6f6ce",
    icons: [
      { name: "Tent", label: "露营" }, { name: "Trees", label: "公园" }, { name: "MountainSnow", label: "登山" },
      { name: "Compass", label: "探险" }, { name: "Binoculars", label: "观鸟" }, { name: "Backpack", label: "背包" },
    ],
    templates: [
      { title: "公园寻宝", pointsCost: 30, icon: "Trees", description: "一起找三种不同形状的叶子。" },
      { title: "周末露营日", pointsCost: 120, icon: "Tent", description: "选个好天气，带上帐篷和野餐垫。" },
    ],
  },
  {
    name: "亲子时光", color: "#9b304f", soft: "#ffe5f1",
    icons: [
      { name: "HeartHandshake", label: "陪伴" }, { name: "ChefHat", label: "烘焙" }, { name: "Dices", label: "桌游" },
      { name: "Guitar", label: "弹唱" }, { name: "Dog", label: "遛狗" }, { name: "Sofa", label: "沙发" },
    ],
    templates: [
      { title: "家庭桌游夜", pointsCost: 25, icon: "Dices", description: "由你选游戏，全家一起玩一局。" },
      { title: "亲子烘焙课", pointsCost: 50, icon: "ChefHat", description: "和家人一起做一盘造型小饼干。" },
    ],
  },
  {
    name: "生活特权", color: "#864b09", soft: "#fff2bd",
    icons: [
      { name: "Crown", label: "小国王" }, { name: "KeyRound", label: "钥匙" }, { name: "Utensils", label: "点菜" },
      { name: "AlarmClock", label: "闹钟" }, { name: "Moon", label: "晚安" }, { name: "Star", label: "许愿" },
    ],
    templates: [
      { title: "今晚我点菜", pointsCost: 15, icon: "Utensils", description: "从家里的拿手菜中选一道。" },
      { title: "当半天小管家", pointsCost: 40, icon: "Crown", description: "和家人商量好预算，安排周末半天的活动。" },
    ],
  },
  {
    name: "特别体验", color: "#0a607d", soft: "#d5f5ff",
    icons: [
      { name: "Ticket", label: "门票" }, { name: "FerrisWheel", label: "摩天轮" }, { name: "Plane", label: "飞机" },
      { name: "TrainFront", label: "火车" }, { name: "Rocket", label: "火箭" }, { name: "Landmark", label: "博物馆" },
    ],
    templates: [
      { title: "去动物园看朋友", pointsCost: 120, icon: "Ticket", description: "出发前选好最想看的三种动物。" },
      { title: "参观科技馆", pointsCost: 100, icon: "Rocket", description: "挑一个最想体验的互动展区。" },
    ],
  },
];

const iconGroups = new Map(rewardGroups.flatMap(group => group.icons.map(icon => [icon.name, group] as const)));

export function groupForIcon(icon?: string): RewardGroup {
  return iconGroups.get(icon ?? "") ?? rewardGroups[0];
}

export function categoryOf(reward: { icon?: string; category?: string }): string {
  return reward.category?.trim() || groupForIcon(reward.icon).name;
}
