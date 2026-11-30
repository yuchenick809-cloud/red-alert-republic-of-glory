import type { CampId, CountryDef, CountryId } from './types';

export const CAMP_INFO: Record<CampId, { name: string; nameEn: string; color: string; desc: string }> = {
  china: {
    name: '中国 (共和国之辉)',
    nameEn: 'China (Republic of Glory)',
    color: '#de2910',
    desc: '《共和国之辉》核心强国：解放军部署碉堡火力惊人，两栖武装矿车，融合盟苏尖端科技与海陆空全能编队！',
  },
  allies: {
    name: '盟军阵营',
    nameEn: 'Allied Forces',
    color: '#1e88e5',
    desc: '高科技精确打击：光棱塔串联激光、幻影坦克伪装、超时空传送仪、闪电风暴与空军制空权！',
  },
  soviets: {
    name: '苏军阵营',
    nameEn: 'Soviet Union',
    color: '#c62828',
    desc: '钢铁洪流重装推进：天启坦克、基洛夫空艇、磁暴线圈、尤里心灵控制、铁幕装置与核弹发射井！',
  },
};

export const COUNTRIES: Record<CountryId, CountryDef> = {
  china: {
    id: 'china',
    camp: 'china',
    name: '中国',
    nameEn: 'China',
    flagColors: ['#de2910', '#ffde00', '#de2910'],
    emblem: '★',
    specialUnitOrBuilding: '解放军 / 99式主战坦克 / 中国矿车 / 航母+天启混编',
    bonusDesc: '解放军部署超强火力，中国矿车两栖高载量，融合天启、光棱、幻影、黑鹰、无畏与双超武！',
  },
  usa: {
    id: 'usa',
    camp: 'allies',
    name: '美国',
    nameEn: 'USA',
    flagColors: ['#1d3557', '#ffffff', '#e63946'],
    emblem: '🦅',
    specialUnitOrBuilding: '美国空降部队 (Airborne)',
    bonusDesc: '空指部免费定期呼叫 8 名美国大兵空降敌后，机动渗透极强。',
  },
  korea: {
    id: 'korea',
    camp: 'allies',
    name: '韩国',
    nameEn: 'Korea',
    flagColors: ['#ffffff', '#cd2e3a', '#0047a0'],
    emblem: '☯',
    specialUnitOrBuilding: '黑鹰战机 (Black Eagle)',
    bonusDesc: '拥有速度更快、装甲更厚、火力更强的精锐黑鹰战机取代入侵者战机。',
  },
  france: {
    id: 'france',
    camp: 'allies',
    name: '法国',
    nameEn: 'France',
    flagColors: ['#0055a4', '#ffffff', '#ef4135'],
    emblem: '⚜',
    specialUnitOrBuilding: '巨炮 (Grand Cannon)',
    bonusDesc: '可建造超远射程重型阵地火炮“巨炮”，一炮覆盖半个战场，防守无敌。',
  },
  germany: {
    id: 'germany',
    camp: 'allies',
    name: '德国',
    nameEn: 'Germany',
    flagColors: ['#1a1a1a', '#dd0000', '#ffce00'],
    emblem: '✠',
    specialUnitOrBuilding: '坦克杀手 (Tank Destroyer)',
    bonusDesc: '专属反装甲履带歼击车，对犀牛、天启等重型坦克拥有毁灭性穿甲打击。',
  },
  britain: {
    id: 'britain',
    camp: 'allies',
    name: '英国',
    nameEn: 'Great Britain',
    flagColors: ['#012169', '#ffffff', '#c8102e'],
    emblem: '♛',
    specialUnitOrBuilding: '狙击手 (Sniper)',
    bonusDesc: '超远射程一枪毙命的精英狙击手，彻底克制步兵海、尤里与谭雅。',
  },
  russia: {
    id: 'russia',
    camp: 'soviets',
    name: '苏俄',
    nameEn: 'Russia',
    flagColors: ['#ffffff', '#0039a6', '#d52b1e'],
    emblem: '☭',
    specialUnitOrBuilding: '磁能坦克 (Tesla Tank)',
    bonusDesc: '高机动移动式磁暴战车，强力高压电弧穿透防御，擅长奇袭矿区与基地。',
  },
  iraq: {
    id: 'iraq',
    camp: 'soviets',
    name: '伊拉克',
    nameEn: 'Iraq',
    flagColors: ['#ce1126', '#ffffff', '#007a3d'],
    emblem: '☢',
    specialUnitOrBuilding: '辐射工兵 (Desolator)',
    bonusDesc: '部署后在地面释放大范围高浓度绿色核辐射，瞬间融化敌方步兵与轻型战车！',
  },
  libya: {
    id: 'libya',
    camp: 'soviets',
    name: '利比亚',
    nameEn: 'Libya',
    flagColors: ['#239e46', '#111111', '#e70013'],
    emblem: '💥',
    specialUnitOrBuilding: '自爆卡车 (Demolition Truck)',
    bonusDesc: '满载战术核弹头的自爆卡车，搭配铁幕冲入敌阵可瞬间摧毁整片基地！',
  },
  cuba: {
    id: 'cuba',
    camp: 'soviets',
    name: '古巴',
    nameEn: 'Cuba',
    flagColors: ['#002a8f', '#ffffff', '#cf142b'],
    emblem: '💣',
    specialUnitOrBuilding: '恐怖分子 (Terrorist)',
    bonusDesc: '极低造价的高爆人体炸弹，配合防空履带车突袭敌方建筑与矿车极具威胁。',
  },
};

export const COUNTRY_LIST: CountryDef[] = Object.values(COUNTRIES);

export function getCampOfCountry(country: CountryId): CampId {
  return COUNTRIES[country].camp;
}
