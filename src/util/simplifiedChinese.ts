import * as OpenCC from 'opencc-js';

let converterFn: ((text: string) => string) | undefined;

function getConverter(): (text: string) => string {
    if (!converterFn) {
        try {
            converterFn = OpenCC.Converter({ from: 'tw', to: 'cn' });
        }
        catch {
            converterFn = (text: string) => text;
        }
    }
    return converterFn;
}

const CJK_REGEX = /[\u3400-\u9fff\uf900-\ufaff]/;

/**
 * Converts Traditional Chinese text (from Taiwan RA2 CSF / MOD files) into Mainland Simplified Chinese.
 * Non-CJK strings bypass the converter for zero overhead.
 */
export function toSimplifiedChinese(text: string): string {
    if (!text || !CJK_REGEX.test(text)) {
        return text;
    }
    let converted = getConverter()(text);
    // Polish common Red Alert 2 Mainland terms that TW->CN sometimes keeps awkward
    converted = converted
        .replace(/光稜/g, '光棱')
        .replace(/磁暴線圈/g, '磁暴线圈')
        .replace(/磁能反應爐/g, '磁能反应炉')
        .replace(/礦石精煉廠/g, '矿石精炼厂')
        .replace(/戰車工廠/g, '战车工厂')
        .replace(/維修工廠/g, '维修工厂')
        .replace(/作戰實驗室/g, '作战实验室')
        .replace(/超時空/g, '超时空')
        .replace(/動員兵/g, '动员兵')
        .replace(/天啟/g, '天启')
        .replace(/驅逐艦/g, '驱逐舰')
        .replace(/伺服器/g, '服务器')
        .replace(/螢幕/g, '屏幕')
        .replace(/滑鼠/g, '鼠标')
        .replace(/網路/g, '网络')
        .replace(/選單/g, '菜单')
        .replace(/預設/g, '默认')
        .replace(/儲存/g, '保存')
        .replace(/檔案/g, '文件')
        .replace(/資訊/g, '信息');
    return converted;
}
