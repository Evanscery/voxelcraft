# 方块材质目录（Minecraft 1.21.1）

格式：`方块 #平均色 L明度(0 黑–100 白) [可用变体]`。变体名为 `基础名去掉 _planks/_bricks 等复数后缀 + _stairs/_slab/_wall…`，拼错时 issues 会给出候选。需要按颜色找材质时用 `voxel_materials`，想看实物用 `voxel_palette`。

## 木材
每种木材 W 都有：W_planks、W_log、W_wood、stripped_W_log、stripped_W_wood、W_stairs、W_slab、W_fence、W_fence_gate、W_door、W_trapdoor、W_leaves（竹为 bamboo_block/bamboo_planks/bamboo_mosaic；绯红/诡异为 _stem/_hyphae）。
- oak: planks #a2834f L57 · log #82673e L45 · stripped #a98952 L59
- spruce: planks #735531 L38 · log #543b20 L27 · stripped #6f5532 L38
- birch: planks #c0af79 L72 · log #cdc5ad L80 · stripped #c2ae75 L72
- jungle: planks #a07351 L52 · log #755930 L40 · stripped #a98053 L57
- acacia: planks #a85a32 L47 · log #7f5d47 L42 · stripped #aa5c38 L48
- dark_oak: planks #432b14 L20 · log #402e18 L20 · stripped #45331d L23
- mangrove: planks #763631 L31 · log #5d3a2a L28 · stripped #72312e L29
- cherry: planks #e3b3ad L77 · log #78575b L41 · stripped #da9b99 L70
- bamboo: planks #c1ad50 L71 · log #858f3c L57 · stripped #baa64d L68
- crimson: planks #653147 L28 · log #672632 L25 · stripped #823956 L35
- warped: planks #2b6963 L40 · log #38555e L34 · stripped #378c88 L53

## 16 色系列
每种颜色 C 都有：C_wool、C_carpet、C_concrete、C_concrete_powder、C_terracotta、C_glazed_terracotta、C_stained_glass、C_stained_glass_pane、C_bed、C_banner、C_candle。另有无色的 terracotta、glass、glass_pane。
- white: concrete #cfd5d6 L85 · terracotta #d2b2a1 L75 · wool #eaeced L93
- light_gray: concrete #7d7d73 L52 · terracotta #876b62 L48 · wool #8e8e87 L59
- gray: concrete #373a3e L24 · terracotta #3a2a24 L19 · wool #3f4448 L29
- black: concrete #080a0f L3 · terracotta #251710 L9 · wool #15151a L7
- brown: concrete #603c20 L29 · terracotta #4d3324 L24 · wool #724829 L35
- red: concrete #8e2121 L32 · terracotta #8f3d2f L37 · wool #a12723 L36
- orange: concrete #e06101 L57 · terracotta #a25426 L44 · wool #f17614 L63
- yellow: concrete #f1af15 L76 · terracotta #ba8523 L59 · wool #f9c628 L82
- lime: concrete #5ea919 L62 · terracotta #687635 L47 · wool #70b91a L68
- green: concrete #495b24 L36 · terracotta #4c532a L34 · wool #556e1c L43
- cyan: concrete #157788 L46 · terracotta #575b5b L38 · wool #158a91 L52
- light_blue: concrete #2489c7 L54 · terracotta #716d8a L47 · wool #3aafd9 L67
- blue: concrete #2d2f8f L25 · terracotta #4a3c5b L28 · wool #35399d L30
- purple: concrete #64209c L30 · terracotta #764656 L36 · wool #7a2aad L36
- magenta: concrete #a9309f L43 · terracotta #96586d L45 · wool #be45b4 L50
- pink: concrete #d6658f L58 · terracotta #a24e4f L44 · wool #ee8dac L70

## 石材
andesite #888889 L57 [slab/stairs/wall]; basalt #4d4d52 L33; bedrock #555555 L36; blackstone #2a2429 L15 [slab/stairs/wall]; calcite #dfe0dd L89; chiseled_deepslate #363637 L23; chiseled_polished_blackstone #363139 L21; chiseled_quartz_block #e8e3da L90; chiseled_red_sandstone #b6611d L50; chiseled_sandstone #dcd1a3 L84; chiseled_tuff #5b6059 L40; cobbled_deepslate #4d4d51 L33 [slab/stairs/wall]; cobblestone #807f80 L53 [slab/stairs/wall]; crying_obsidian #210a3c L8; cut_red_sandstone #b96420 L51 [slab]; cut_sandstone #ddd2a5 L84 [slab]; dark_prismarine #345c4c L36 [slab/stairs]; deepslate #545456 L36; diorite #bdbcbd L76 [slab/stairs/wall]; dripstone_block #866c5d L48; end_stone #dcdf9e L87; gilded_blackstone #382b26 L19; granite #956756 L48 [slab/stairs/wall]; grindstone #514534 L30; lodestone #85878a L56; magma_block #8e3f1f L37; mossy_cobblestone #6e775f L49 [slab/stairs/wall]; netherrack #622626 L24; obsidian #0f0b19 L4; pointed_dripstone #81675a L46; polished_andesite #848786 L56 [slab/stairs]; polished_basalt #5e5d60 L40; polished_blackstone #353139 L21 [slab/stairs/wall]; polished_deepslate #484949 L31 [slab/stairs/wall]; polished_diorite #c1c1c3 L78 [slab/stairs]; polished_granite #9a6b59 L50 [slab/stairs]; polished_tuff #626864 L43 [slab/stairs/wall]; prismarine #63a292 L62 [slab/stairs/wall]; purpur_block #aa7eaa L58 [slab/stairs]; purpur_pillar #ac81ac L59; quartz_block #ece6df L92 [slab/stairs]; quartz_pillar #ebe6df L92; redstone_wire #808080 L54; reinforced_deepslate #575c57 L38; sandstone #dbcfa0 L83 [slab/stairs/wall]; smooth_basalt #49484e L31; smooth_quartz #ede6e0 L92 [slab/stairs]; smooth_red_sandstone #b5621f L50 [slab/stairs]; smooth_sandstone #e0d6aa L85 [slab/stairs]; smooth_stone #9f9f9f L65 [slab]; stone #7e7e7e L53 [slab/stairs]; stonecutter #76706b L48; tuff #6c6d67 L46 [slab/stairs/wall]

## 砖与瓦
bricks #976253 L47 [slab/stairs/wall]; chiseled_nether_bricks #2f181c L12; chiseled_stone_bricks #787778 L50; chiseled_tuff_bricks #696d65 L45; cracked_deepslate_bricks #414141 L28; cracked_deepslate_tiles #353535 L22; cracked_nether_bricks #281418 L9; cracked_polished_blackstone_bricks #2c262c L16; cracked_stone_bricks #767676 L50; deepslate_bricks #474747 L30 [slab/stairs/wall]; deepslate_tiles #373737 L23 [slab/stairs/wall]; end_stone_bricks #dae0a2 L87 [slab/stairs/wall]; mossy_stone_bricks #737969 L50 [slab/stairs/wall]; mud_bricks #89684f L47 [slab/stairs/wall]; nether_bricks #2c161a L10 [fence/slab/stairs/wall]; polished_blackstone_bricks #302b32 L18 [slab/stairs/wall]; prismarine_bricks #63ac9e L65 [slab/stairs]; quartz_bricks #ebe5de L91; stone_bricks #7a7a7a L51 [slab/stairs/wall]; tuff_bricks #62675f L43 [slab/stairs/wall]

## 土、沙、冰雪
clay #a1a6b3 L68; coarse_dirt #77563b L39; dirt #866043 L44; dirt_path #8c6a42 L47; farmland #8b6345 L45; frosted_ice #8cb5fd L73; grass_block #73683d L44; gravel #847f7f L54; ice #92b8fe L74; moss_block #596e2d L43; mud #3c393d L25; mycelium #785e50 L42; packed_ice #8eb4fa L73; packed_mud #8e6b50 L48; podzol #745231 L38; powder_snow #f8fdfd L99; rooted_dirt #90684d L47; sand #dbcfa3 L83; snow #f9fefe L99; snow_block #f9fefe L99; soul_sand #513e33 L28; soul_soil #4c3a2f L26; suspicious_gravel #827d7c L53; suspicious_sand #dacc9f L82

## 自然方块
ancient_debris #5f4139 L31; chorus_plant #808080 L54; cobweb #e5e9ea L92; conduit #63a292 L62; dragon_egg #0d0910 L3; frogspawn #6e5f57 L42; glow_item_frame #aa8b5d L60; heavy_core #808080 L54; item_frame #9b7952 L53; lightning_rod #c56f53 L56; nether_wart_block #730302 L23; sculk #0d1c22 L9; sculk_catalyst #3c4e4f L32; sculk_shrieker #243a3b L23; sculk_vein #808080 L54; sea_pickle #5a6128 L40; shulker_box #aa7eaa L58; sniffer_egg #634631 L32; turtle_egg #e4e3c0 L89

## 金属与矿物
amethyst_block #8662bf L49; amethyst_cluster #a47fcf L59; anvil #464646 L30; bell #432b14 L20; budding_amethyst #8460bb L48; cauldron #404042 L27; chain #333a4a L24; chipped_anvil #464646 L30; chiseled_copper #b8654a L52; coal_block #101010 L5; copper_block #c06c50 L55 [door/trapdoor]; copper_bulb #9c5739 L45; copper_grate #c06c4f L54; cut_copper #bf6b51 L54 [slab/stairs]; damaged_anvil #464646 L30; diamond_block #62ede4 L86; emerald_block #2acb58 L72; gold_block #f6d03e L85; hopper #3e3d40 L26; iron_bars #898b88 L58; iron_block #dcdcdc L88 [door/trapdoor]; lapis_block #1f438c L30; large_amethyst_bud #a17ecb L59; lava_cauldron #404042 L27; medium_amethyst_bud #9e78ca L57; netherite_block #433d40 L27; powder_snow_cauldron #404042 L27; raw_copper_block #9a6a4f L49; raw_gold_block #dea92f L72; raw_iron_block #a6886b L59; redstone_block #b01905 L38; small_amethyst_bud #8463c0 L49; water_cauldron #404042 L27

## 玻璃
glass #b0d6db L83 [pane]; tinted_glass #2f2234 L16

## 光源
beacon #4f7f83 L50; campfire #4f4b44 L32; candle #e8c999 L82; end_rod #d0c6bb L80; glowstone #ac8354 L58; jack_o_lantern #cb8122 L60; lantern #6b5c55 L40; light #808080 L54; ochre_froglight #f8efc2 L94; pearlescent_froglight #f1e9ea L93; redstone_lamp #5f371e L27; redstone_torch #65462c L33; sea_lantern #acc8bf L78; shroomlight #f19347 L69; soul_campfire #4f4b44 L32; soul_lantern #476372 L40; soul_torch #6d735a L47; torch #8b7140 L49; torchflower #65654d L42; verdant_froglight #dcf0da L93; wall_torch #8b7140 L49

## 植物
acacia_leaves #46641b L39; acacia_sapling #777618 L48; allium #9f89b8 L61; azalea #61762d L47; azalea_leaves #5a732c L45; azure_bluet #a9cd7f L78; bamboo #808080 L54; big_dripleaf #6d8b33 L54; birch_leaves #42552b L33; birch_sapling #80a150 L62; brain_coral #c65598 L53; brain_coral_block #cf5b9f L55; brain_coral_fan #cb549a L53; bubble_coral #a118a0 L39; bubble_coral_block #a51aa2 L40; bubble_coral_fan #a0219f L40; cactus #698e39 L55; cave_vines_plant #586626 L41; cherry_leaves #e5adc2 L76; cherry_sapling #a4768f L55; chorus_flower #7b597b L42; cornflower #507993 L49; crimson_fungus #8d2c1e L33; crimson_roots #7e082a L26; dandelion #94ac2b L67; dark_oak_leaves #46651c L39; dark_oak_sapling #3d5b1f L35; dead_brain_coral #867d79 L53; dead_brain_coral_block #7c7672 L50; dead_brain_coral_fan #857d79 L53; dead_bubble_coral #857d79 L53; dead_bubble_coral_block #847c77 L52; dead_bubble_coral_fan #8d8782 L57; dead_bush #6b4f29 L36; dead_fire_coral #89807c L54; dead_fire_coral_block #847c78 L52; dead_fire_coral_fan #7d7673 L50; dead_horn_coral #8f8782 L57; dead_horn_coral_block #867e7a L53; dead_horn_coral_fan #867e79 L53; dead_tube_coral #766f6c L47; dead_tube_coral_block #827b78 L52; dead_tube_coral_fan #807a76 L52; dried_kelp_block #2e3724 L22; fern #475c2b L36; fire_coral #a7262f L37; fire_coral_block #a4232f L37; fire_coral_fan #9f232e L35; flower_pot #855c41 L43; flowering_azalea #69743c L47; flowering_azalea_leaves #646f3d L45; glow_lichen #808080 L54; hanging_roots #a1735c L53; horn_coral #d1ba3f L76; horn_coral_block #d8c842 L80; horn_coral_fan #ceb73d L74; jungle_leaves #49671a L40; jungle_sapling #305111 L31; kelp #588e2d L54; large_fern #4b622e L39; lilac #897c7f L53; lily_of_the_valley #7baf5f L66; lily_pad #114319 L24; mangrove_leaves #3d5618 L33; mangrove_propagule #60af54 L65; mangrove_roots #4b3c27 L26; muddy_mangrove_roots #453b2f L25; nether_sprouts #149785 L56; oak_leaves #43611b L37; oak_sapling #4e6b29 L42; oxeye_daisy #b3ca8f L79; peony #57655e L42; pitcher_plant #687e5d L50; poppy #814126 L35; rose_bush #625426 L36; seagrass #337e09 L47; short_grass #536c33 L42; small_dripleaf #5f7a2d L48; spore_blossom #9a7a62 L54; spruce_leaves #304c30 L29; spruce_sapling #2d3c25 L23; sugar_cane #558f23 L54; sunflower #39871f L50; tall_grass #495f2d L37; tube_coral #3053c5 L39; tube_coral_block #3157cf L41; tube_coral_fan #335cd1 L43; twisting_vines #148f7c L53; vine #808080 L54; warped_fungus #4a6d58 L43; warped_roots #148a7c L52; weeping_vines #690100 L20; wither_rose #292d17 L17

## 装饰与家具
barrel #775935 L40; bee_nest #b68f50 L62; beehive #a68651 L58; blast_furnace #636263 L42; bone_block #dcd8c2 L86; bookshelf #8c7145 L49; brewing_stand #766861 L45; cake #c2917b L64; cartography_table #4f3a24 L26; carved_pumpkin #b56a16 L52; chest #a69174 L61; chiseled_bookshelf #808080 L54; composter #794c24 L37; crafter #665f5d L41; crafting_table #896740 L46; decorated_pot #985e44 L46; enchanting_table #422c38 L21; ender_chest #76737a L49; fletching_table #bcaa7a L70; furnace #6c6b6b L45; hay_block #a68a19 L58; honey_block #f8ad2b L76; honeycomb_block #e5941e L68; jukebox #5b3e2c L29; ladder #7d6137 L43; lectern #987646 L52; loom #7a6346 L44; melon #71911e L56; note_block #593b29 L28; pumpkin #c57518 L57; respawn_anchor #23133a L10; scaffolding #b6984c L64; slime_block #70c05c L71; smithing_table #3b292c L19; smoker #5e5851 L38; sponge #c4c04b L76; target #e4ada3 L76; trapped_chest #a69174 L61; trial_spawner #364653 L29; vault #353b43 L24; wet_sponge #abb546 L71

## 机关与杂项
activator_rail #73574a L40; calibrated_sculk_sensor #12333f L19; comparator #a09d9b L65; daylight_detector #635641 L37; detector_rail #7b695a L46; dispenser #686868 L44; dropper #686767 L44; lever #7f7d7b L52; moving_piston #808080 L54; observer #5b5b5b L39; piston #786e5d L47; powered_rail #8a6e4a L48; rail #7e7059 L48; repeater #9d9b99 L64; sculk_sensor #0a2f39 L17; sticky_piston #6e755f L48; tnt #a44840 L43; tripwire #818181 L54; tripwire_hook #9f8355 L56

铜块有 4 个氧化阶段（copper → exposed → weathered → oxidized），每个都有 cut_ 与 waxed_ 版本；矿石有 _ore 与 deepslate_*_ore。

## 风格配色要点
- 日式寺社：屋面 `hiwada`（桧皮葺，近黑，blackstone）或 `kawara`（本瓦，deepslate_tile）；柱与贯 `stripped_spruce_log` / `spruce`；白壁 `white_concrete`，占立面 30–50%；朱漆 `red_terracotta`；石基 `stone_bricks` + `cobblestone`。
- 中式殿阁：屋面 `deepslate_tile`；朱柱 `red_terracotta` / `red_concrete`；金黄点缀 `yellow_terracotta` / `gold_block`（少量）；台基 `smooth_stone`。
- 欧式中世纪：墙基 `cobblestone` / `stone_bricks`，木框 `dark_oak_log` / `spruce` + 填充 `white_terracotta`；屋面 `spruce` / `deepslate_tile`；烟囱 `bricks`。
- 哥特：墙 `stone_bricks` / `polished_deepslate` / `deepslate_bricks`，窗框 `polished_andesite`；屋面 `deepslate_tile` 陡坡；彩窗 `*_stained_glass_pane`。
- 地中海 / 沙漠：墙 `smooth_sandstone` / `white_terracotta`，屋面 `bricks` / `granite`（红瓦感），点缀 `cyan_terracotta`。
- 奇幻：`calcite` / `smooth_quartz` 白墙，`warped` / `crimson` 木，`amethyst_block`、`prismarine`、`end_rod`、`sea_lantern` 点缀；洋葱顶、尖锥顶用彩色材料。
- 蒸汽朋克：深色木 `dark_oak` + 铆接感的铜 `waxed_copper_block` / `waxed_cut_copper` / `waxed_copper_grate`（用 `waxed_` 版：不会氧化变绿；想要铜绿就选 `waxed_oxidized_*`），砖 `bricks`、深石 `polished_blackstone` 作机器底座；铁件 `iron_block` / `iron_bars` / `chain`；细铜管 `lightning_rod`；暖光 `waxed_copper_bulb[lit=true]` / `lantern` / `redstone_lamp[lit=true]`。蒙皮、帆布用 `white_wool` / `brown_wool` / `red_wool` 条纹。魔法元素点缀 `amethyst_block`、`end_rod`、`sea_lantern`、`crying_obsidian`。
