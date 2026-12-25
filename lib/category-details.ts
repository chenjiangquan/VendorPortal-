import type { DescriptionDetailRow } from "./product-description";

type Field = [label: string, zh: string, format?: "cm" | "kg" | "W" | "count" | "yesNo"];
const capacity: Field = ["Maximum Load", "最大承重", "kg"];
const seats: Field = ["Seating Capacity", "座位数", "count"];
const seatHeight: Field = ["Seat Height", "座高", "cm"];
const seating: Field[] = [seatHeight, ["Seat Width", "座宽", "cm"], ["Backrest Height", "靠背高度", "cm"], capacity];
const sofa: Field[] = [seats, seatHeight, ["Seat Depth", "座深", "cm"], ["Filling Material", "填充材料"], capacity];
const thickness: Field = ["Tabletop Thickness", "桌面厚度", "cm"];
const table: Field[] = [thickness, capacity];
const set: Field[] = [["Number of Pieces", "件数", "count"], ["Items Included", "包含物品"]];
const storage: Field[] = [["Number of Doors", "门数", "count"], ["Number of Drawers", "抽屉数", "count"],
  ["Number of Shelves", "层板数", "count"], ["Adjustable Shelves", "层板可调", "yesNo"]];
const bed: Field[] = [["Mattress Size", "适用床垫尺寸"], ["Headboard Height", "床头高度", "cm"],
  ["Mattress Included", "含床垫", "yesNo"], ["Storage", "储物功能", "yesNo"]];

export const categoryFields: Record<string, Field[]> = {
  sofas: sofa, "outdoor-sofas": sofa,
  "sofa-beds": [["Extended Dimensions", "展开尺寸"], ["Mattress Thickness", "床垫厚度", "cm"],
    ["Opening Mechanism", "展开方式"], ["Storage", "储物功能", "yesNo"]],
  "dining-tables": [seats, thickness, ["Extendable", "可伸缩", "yesNo"], ["Extended Dimensions", "伸展后尺寸"]],
  "furniture-sets": set, "patio-furniture-sets": set, ottomans: [seatHeight, capacity], futons: sofa,
  "coffee-tables": table, "side-tables": table, "outdoor-tables": table, desks: table,
  "dining-chairs": seating, armchairs: seating, "outdoor-chairs": seating, "bar-stools": seating,
  "office-chairs": [["Adjustable Height", "高度可调", "yesNo"], ["Swivel", "可旋转", "yesNo"],
    ["Armrest Type", "扶手类型"], ["Lumbar Support", "腰部支撑", "yesNo"]],
  beds: bed, "bed-frames": bed, cabinets: storage, wardrobes: storage, sideboards: storage,
  "shoe-cabinets": storage, "filing-cabinets": storage, "tv-stands": storage, dressers: storage,
  "bedside-tables": storage, bookcases: storage, "shelving-units": storage,
  lighting: [["Wattage", "功率", "W"], ["Bulb Base", "灯头类型"], ["Colour Temperature", "色温"],
    ["Bulb Included", "含灯泡", "yesNo"]],
  rugs: [["Pile Height", "绒毛高度", "cm"], ["Weave", "编织方式"], ["Non-Slip", "防滑", "yesNo"],
    ["Machine Washable", "可机洗", "yesNo"]]
};

export function activeDetails(rows: DescriptionDetailRow[], categoryId: string) {
  return rows.filter(row => !row.id.startsWith("spec:") || row.id.startsWith("spec:" + categoryId + ":"));
}
