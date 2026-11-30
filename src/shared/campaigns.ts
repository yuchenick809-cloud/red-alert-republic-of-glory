import type { CampaignMissionDef } from './types';

// ============================================================
// 《红色警戒2：共和国之辉》 Classic Campaign Missions
// ============================================================

export const CAMPAIGN_MISSIONS: CampaignMissionDef[] = [
  {
    id: 'camp_1_homeland',
    index: 1,
    title: '第一关：保卫疆土',
    subtitle: 'Defense of the Homeland',
    mapId: 'country_swing',
    playerCountry: 'china',
    enemyCountry: 'usa',
    briefing:
      '指挥官，敌方先头部队已越过边境并企图夺取中央矿区与钻油井！迅速展开中国基地车，部署解放军战士构筑防线，组建 99 式坦克装甲编队，彻底击溃敌军前哨基地！',
    startingCredits: 15000,
    aiDifficulty: 'easy',
    objectives: [
      { id: 'obj_deploy', text: '建立基地并建造兵营与矿石精炼厂', primary: true },
      { id: 'obj_destroy', text: '摧毁敌方全部军事建筑', primary: true },
    ],
    reinforcementTimeSec: 90,
  },
  {
    id: 'camp_2_urban',
    index: 2,
    title: '第二关：钢铁都市',
    subtitle: 'Iron Metropolis',
    mapId: 'urban_rush',
    playerCountry: 'china',
    enemyCountry: 'france',
    briefing:
      '敌军法国部队占领了重工业城市并部署了远程巨炮！利用解放军战士占领街头高楼形成火力网，派遣工程师控制科技钻油井，用光棱坦克与黑鹰战机拔除敌方防御核心！',
    startingCredits: 18000,
    aiDifficulty: 'medium',
    objectives: [
      { id: 'obj_destroy', text: '瓦解敌军城市防线并摧毁全部敌方建筑', primary: true },
    ],
    reinforcementTimeSec: 120,
  },
  {
    id: 'camp_3_strait',
    index: 3,
    title: '第三关：海峡风暴',
    subtitle: 'Storm Over the Strait',
    mapId: 'strait_clash',
    playerCountry: 'china',
    enemyCountry: 'korea',
    briefing:
      '东岸敌军依托黑鹰战机群与舰队封锁了海峡！充分发挥中国两栖矿车与两栖工程师的优势，抢占中央要塞岛，组建航母、宙斯盾与无畏战舰混合编队强渡海峡！',
    startingCredits: 22000,
    aiDifficulty: 'medium',
    objectives: [
      { id: 'obj_destroy', text: '夺取制海权并消灭海峡对岸所有敌军基地', primary: true },
    ],
    reinforcementTimeSec: 140,
  },
  {
    id: 'camp_4_arctic',
    index: 4,
    title: '第四关：冰天雪地大反击',
    subtitle: 'Arctic Counterattack',
    mapId: 'arctic_circle',
    playerCountry: 'china',
    enemyCountry: 'russia',
    briefing:
      '极地寒流来袭，苏军天启坦克与基洛夫空艇正集结于冰原对岸！抢占中央宝石岛获取无穷资金，建造爱国者防空网与核弹发射井，粉碎极地钢铁洪流！',
    startingCredits: 25000,
    aiDifficulty: 'brutal',
    objectives: [
      { id: 'obj_destroy', text: '击退苏军极地重装集团并彻底摧毁敌方基地', primary: true },
    ],
    reinforcementTimeSec: 160,
  },
  {
    id: 'camp_5_final',
    index: 5,
    title: '第五关：共和国之辉',
    subtitle: 'Glory of the Republic',
    mapId: 'shallow_grave',
    playerCountry: 'china',
    enemyCountry: 'iraq',
    briefing:
      '终极决战打响！联军精锐已向我方总攻，核弹与闪电风暴随时可能降临。统筹三军——天启坦克、光棱坦克、幻影坦克、基洛夫与终极超武齐发，赢得最终胜利！',
    startingCredits: 35000,
    aiDifficulty: 'brutal',
    objectives: [
      { id: 'obj_destroy', text: '消灭所有敌方势力，成就共和国之辉！', primary: true },
    ],
    reinforcementTimeSec: 180,
  },
];
