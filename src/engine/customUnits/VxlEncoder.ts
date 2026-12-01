import { DataStream } from '@/data/DataStream';
import { Palette } from '@/data/Palette';
import { VirtualFile } from '@/data/vfs/VirtualFile';
import { normals4 } from '@/data/vxl/normals';

export interface VxlBoundsOptions {
    scale?: number;
    zMinOffset?: number;
    sectionName?: string;
}

/**
 * 3D sculpting grid + spec-compliant Westwood Red Alert 2 .VXL / .HVA / .SHP encoder.
 *
 * Coordinate convention verified against VxlBuilder (Rx(-90deg) * Rz(+90deg)):
 *   +X = Nose / Front forward   (0 = rear tail, sizeX - 1 = front nose)
 *   Y  = Left / Right wingspan  ((sizeY - 1) / 2 = centerline)
 *   +Z = Up / Height            (0 = bottom/wheels/belly, sizeZ - 1 = top roof/tailfin)
 */
export class VoxelGrid {
    public readonly sizeX: number;
    public readonly sizeY: number;
    public readonly sizeZ: number;
    public readonly centerY: number;
    public readonly colors: Uint8Array;

    constructor(sizeX: number, sizeY: number, sizeZ: number) {
        this.sizeX = sizeX;
        this.sizeY = sizeY;
        this.sizeZ = sizeZ;
        this.centerY = (sizeY - 1) / 2;
        this.colors = new Uint8Array(sizeX * sizeY * sizeZ);
    }

    private idx(x: number, y: number, z: number): number {
        return x + this.sizeX * (y + this.sizeY * z);
    }

    public inBounds(x: number, y: number, z: number): boolean {
        return x >= 0 && x < this.sizeX && y >= 0 && y < this.sizeY && z >= 0 && z < this.sizeZ;
    }

    public get(x: number, y: number, z: number): number {
        if (!this.inBounds(x, y, z)) {
            return 0;
        }
        return this.colors[this.idx(x, y, z)];
    }

    public set(x: number, y: number, z: number, color: number): void {
        const xi = Math.round(x);
        const yi = Math.round(y);
        const zi = Math.round(z);
        if (this.inBounds(xi, yi, zi)) {
            this.colors[this.idx(xi, yi, zi)] = color & 0xff;
        }
    }

    /**
     * Sets symmetric left/right voxels at distance `dy` from centerline `centerY`.
     */
    public setSymY(x: number, dy: number, z: number, color: number): void {
        const y1 = Math.round(this.centerY - dy);
        const y2 = Math.round(this.centerY + dy);
        this.set(x, y1, z, color);
        this.set(x, y2, z, color);
    }

    public fillBox(
        x0: number,
        x1: number,
        y0: number,
        y1: number,
        z0: number,
        z1: number,
        colorFn: number | ((x: number, y: number, z: number) => number)
    ): void {
        const xa = Math.max(0, Math.round(Math.min(x0, x1)));
        const xb = Math.min(this.sizeX - 1, Math.round(Math.max(x0, x1)));
        const ya = Math.max(0, Math.round(Math.min(y0, y1)));
        const yb = Math.min(this.sizeY - 1, Math.round(Math.max(y0, y1)));
        const za = Math.max(0, Math.round(Math.min(z0, z1)));
        const zb = Math.min(this.sizeZ - 1, Math.round(Math.max(z0, z1)));
        for (let z = za; z <= zb; z++) {
            for (let y = ya; y <= yb; y++) {
                for (let x = xa; x <= xb; x++) {
                    const c = typeof colorFn === 'function' ? colorFn(x, y, z) : colorFn;
                    if (c >= 0) {
                        this.colors[this.idx(x, y, z)] = c & 0xff;
                    }
                }
            }
        }
    }

    public fillSymBox(
        x0: number,
        x1: number,
        dy0: number,
        dy1: number,
        z0: number,
        z1: number,
        colorFn: number | ((x: number, absDy: number, z: number) => number)
    ): void {
        const xa = Math.max(0, Math.round(Math.min(x0, x1)));
        const xb = Math.min(this.sizeX - 1, Math.round(Math.max(x0, x1)));
        const za = Math.max(0, Math.round(Math.min(z0, z1)));
        const zb = Math.min(this.sizeZ - 1, Math.round(Math.max(z0, z1)));
        const dMin = Math.min(dy0, dy1);
        const dMax = Math.max(dy0, dy1);
        for (let z = za; z <= zb; z++) {
            for (let y = 0; y < this.sizeY; y++) {
                const absDy = Math.abs(y - this.centerY);
                if (absDy < dMin - 0.01 || absDy > dMax + 0.01) {
                    continue;
                }
                for (let x = xa; x <= xb; x++) {
                    const c = typeof colorFn === 'function' ? colorFn(x, absDy, z) : colorFn;
                    if (c >= 0) {
                        this.colors[this.idx(x, y, z)] = c & 0xff;
                    }
                }
            }
        }
    }

    public fillEllipsoid(
        cx: number,
        cy: number,
        cz: number,
        rx: number,
        ry: number,
        rz: number,
        colorFn: number | ((x: number, y: number, z: number) => number)
    ): void {
        const xa = Math.max(0, Math.floor(cx - rx));
        const xb = Math.min(this.sizeX - 1, Math.ceil(cx + rx));
        const ya = Math.max(0, Math.floor(cy - ry));
        const yb = Math.min(this.sizeY - 1, Math.ceil(cy + ry));
        const za = Math.max(0, Math.floor(cz - rz));
        const zb = Math.min(this.sizeZ - 1, Math.ceil(cz + rz));
        for (let z = za; z <= zb; z++) {
            const dz = (z - cz) / Math.max(0.001, rz);
            for (let y = ya; y <= yb; y++) {
                const dy = (y - cy) / Math.max(0.001, ry);
                for (let x = xa; x <= xb; x++) {
                    const dx = (x - cx) / Math.max(0.001, rx);
                    if (dx * dx + dy * dy + dz * dz <= 1.0) {
                        const c = typeof colorFn === 'function' ? colorFn(x, y, z) : colorFn;
                        if (c >= 0) {
                            this.colors[this.idx(x, y, z)] = c & 0xff;
                        }
                    }
                }
            }
        }
    }

    /**
     * Sculpt a 3D cylindrical wheel along the Y axis on both left & right sides (`±dy0..±dy1`).
     */
    public addSymWheelPair(
        cx: number,
        cz: number,
        radius: number,
        dyInner: number,
        dyOuter: number,
        tireColor: number = 60,
        treadAltColor: number = 56,
        rimColor: number = 44,
        hubColor: number = 38
    ): void {
        const xa = Math.max(0, Math.floor(cx - radius - 1));
        const xb = Math.min(this.sizeX - 1, Math.ceil(cx + radius + 1));
        const za = Math.max(0, Math.floor(cz - radius - 1));
        const zb = Math.min(this.sizeZ - 1, Math.ceil(cz + radius + 1));
        for (let z = za; z <= zb; z++) {
            for (let x = xa; x <= xb; x++) {
                const dx = x - cx;
                const dz = z - cz;
                const r = Math.sqrt(dx * dx + dz * dz);
                if (r > radius + 0.25) {
                    continue;
                }
                for (let y = 0; y < this.sizeY; y++) {
                    const absDy = Math.abs(y - this.centerY);
                    if (absDy < dyInner - 0.1 || absDy > dyOuter + 0.1) {
                        continue;
                    }
                    const isOuterFace = absDy >= dyOuter - 0.6;
                    // Slight sidewall bevel on outermost edge
                    if (isOuterFace && r > radius - 0.45) {
                        continue;
                    }
                    let c = tireColor;
                    if (isOuterFace && r <= radius * 0.56) {
                        c = r <= radius * 0.24 ? hubColor : rimColor;
                    }
                    else if (r >= radius - 0.9) {
                        const angleSector = Math.floor(((Math.atan2(dz, dx) + Math.PI) / (2 * Math.PI)) * 10);
                        c = angleSector % 2 === 0 ? tireColor : treadAltColor;
                    }
                    this.colors[this.idx(x, y, z)] = c;
                }
            }
        }
    }

    /**
     * Computes smooth Phong surface normal index into Westwood's 244-vector `normals4` table
     * via weighted 5x5x5 outward empty-space gradient.
     */
    public computeNormalIndex(x: number, y: number, z: number): number {
        let gx = 0;
        let gy = 0;
        let gz = 0;
        for (let dz = -2; dz <= 2; dz++) {
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    if (dx === 0 && dy === 0 && dz === 0) {
                        continue;
                    }
                    if (this.get(x + dx, y + dy, z + dz) === 0) {
                        const distSq = dx * dx + dy * dy + dz * dz;
                        const weight = 1 / (distSq * Math.sqrt(distSq));
                        gx += dx * weight;
                        gy += dy * weight;
                        gz += dz * weight;
                    }
                }
            }
        }
        const len = Math.sqrt(gx * gx + gy * gy + gz * gz);
        if (len < 1e-5) {
            gx = 0;
            gy = 0;
            gz = 1;
        }
        else {
            gx /= len;
            gy /= len;
            gz /= len;
        }
        let bestIdx = 0;
        let bestDot = -2;
        for (let i = 0; i < normals4.length; i++) {
            const n = normals4[i];
            const dot = gx * n.x + gy * n.y + gz * n.z;
            if (dot > bestDot) {
                bestDot = dot;
                bestIdx = i;
            }
        }
        return bestIdx;
    }

    public toVxlVirtualFile(filename: string, opts: VxlBoundsOptions = {}): VirtualFile {
        const scale = opts.scale ?? 0.86;
        const sectionName = opts.sectionName ?? 'Body';
        const { sizeX, sizeY, sizeZ } = this;
        const numCols = sizeX * sizeY;

        const startOffsets = new Int32Array(numCols);
        const endOffsets = new Int32Array(numCols);
        const spanChunks: number[] = [];

        for (let y = 0; y < sizeY; y++) {
            for (let x = 0; x < sizeX; x++) {
                const colIdx = y * sizeX + x;
                let hasAny = false;
                for (let z = 0; z < sizeZ; z++) {
                    if (this.get(x, y, z) !== 0) {
                        hasAny = true;
                        break;
                    }
                }
                if (!hasAny) {
                    startOffsets[colIdx] = -1;
                    endOffsets[colIdx] = -1;
                    continue;
                }

                const colStartByte = spanChunks.length;
                startOffsets[colIdx] = colStartByte;

                let z = 0;
                let lastPacketOffset = colStartByte;
                while (z < sizeZ) {
                    let skipZ = 0;
                    while (z < sizeZ && this.get(x, y, z) === 0) {
                        skipZ++;
                        z++;
                    }
                    const runStart = z;
                    while (z < sizeZ && this.get(x, y, z) !== 0) {
                        z++;
                    }
                    const count = z - runStart;
                    lastPacketOffset = spanChunks.length;
                    spanChunks.push(skipZ & 0xff, count & 0xff);
                    for (let rz = runStart; rz < z; rz++) {
                        const colorIdx = this.get(x, y, rz);
                        const normalIdx = this.computeNormalIndex(x, y, rz);
                        spanChunks.push(colorIdx & 0xff, normalIdx & 0xff);
                    }
                    spanChunks.push(count & 0xff);
                }

                endOffsets[colIdx] = lastPacketOffset;
            }
        }

        const spanTableBytes = numCols * 4;
        const bodySize = spanTableBytes * 2 + spanChunks.length;
        const headerSize = 802; // 16 + 4*4 + 2 + 768
        const sectionHeaderSize = 28;
        const sectionTailerSize = 92;
        const totalSize = headerSize + sectionHeaderSize + bodySize + sectionTailerSize;

        const buffer = new ArrayBuffer(totalSize);
        const stream = new DataStream(buffer);
        stream.dynamicSize = false;

        // 1. VXL file header (802 bytes)
        writeFixedCString(stream, 'Voxel Animation', 16);
        stream.writeUint32(1); // paletteCount
        stream.writeUint32(1); // headerCount
        stream.writeUint32(1); // tailerCount
        stream.writeUint32(bodySize);
        stream.writeUint8(16); // paletteRemapStart
        stream.writeUint8(31); // paletteRemapEnd
        for (let i = 0; i < 768; i++) {
            stream.writeUint8(0);
        }

        // 2. Section header (28 bytes)
        writeFixedCString(stream, sectionName, 16);
        stream.writeUint32(0); // limb index
        stream.writeUint32(1); // unknown1
        stream.writeUint32(2); // unknown2

        // 3. Body: startingOffsets + endingOffsets + voxel span stream
        for (let i = 0; i < numCols; i++) {
            stream.writeInt32(startOffsets[i]);
        }
        for (let i = 0; i < numCols; i++) {
            stream.writeInt32(endOffsets[i]);
        }
        for (let i = 0; i < spanChunks.length; i++) {
            stream.writeUint8(spanChunks[i]);
        }

        // 4. Section tailer (92 bytes)
        stream.writeUint32(0); // startingSpanOffset
        stream.writeUint32(spanTableBytes); // endingSpanOffset
        stream.writeUint32(spanTableBytes * 2); // dataSpanOffset
        stream.writeFloat32(1.0); // hvaMultiplier
        // 3x4 identity transform matrix (row-major)
        const ident3x4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
        for (const v of ident3x4) {
            stream.writeFloat32(v);
        }

        const spanWorldX = sizeX * scale;
        const spanWorldY = sizeY * scale;
        const spanWorldZ = sizeZ * scale;
        const minZ = opts.zMinOffset ?? 0;

        stream.writeFloat32(-spanWorldX / 2);
        stream.writeFloat32(-spanWorldY / 2);
        stream.writeFloat32(minZ);

        stream.writeFloat32(spanWorldX / 2);
        stream.writeFloat32(spanWorldY / 2);
        stream.writeFloat32(minZ + spanWorldZ);

        stream.writeUint8(sizeX);
        stream.writeUint8(sizeY);
        stream.writeUint8(sizeZ);
        stream.writeUint8(4); // normalsMode = 4 (Tiberian Sun / RA2 244-entry normals4)

        stream.seek(0);
        return new VirtualFile(stream, filename.toLowerCase());
    }
}

export function createSingleSectionHvaVirtualFile(filename: string, sectionName: string = 'Body'): VirtualFile {
    // 16B header filename + 4B numFrames + 4B numSections + 16B sectionName + 48B 3x4 matrix = 88B
    const buffer = new ArrayBuffer(88);
    const stream = new DataStream(buffer);
    stream.dynamicSize = false;

    writeFixedCString(stream, filename.slice(0, 15), 16);
    stream.writeInt32(1); // numFrames
    stream.writeInt32(1); // numSections
    writeFixedCString(stream, sectionName, 16);

    const ident3x4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    for (const v of ident3x4) {
        stream.writeFloat32(v);
    }

    stream.seek(0);
    return new VirtualFile(stream, filename.toLowerCase());
}

/**
 * High-resolution 3x3 supersampled RGB painter that downsamples to 60x48 and quantizes
 * against `cameo.pal` (indices 1..255, avoiding transparent index 0) with subtle ordered dithering.
 */
export class CameoPainter {
    public readonly width: number = 60;
    public readonly height: number = 48;
    public readonly ss: number = 3;
    public readonly hiW: number = 180;
    public readonly hiH: number = 144;
    private readonly rgb: Float32Array;

    constructor() {
        this.rgb = new Float32Array(this.hiW * this.hiH * 3);
    }

    public setPixel(x: number, y: number, r: number, g: number, b: number, alpha: number = 1): void {
        const xi = Math.round(x);
        const yi = Math.round(y);
        if (xi < 0 || xi >= this.hiW || yi < 0 || yi >= this.hiH || alpha <= 0) {
            return;
        }
        const i = (yi * this.hiW + xi) * 3;
        const a = Math.max(0, Math.min(1, alpha));
        this.rgb[i] = this.rgb[i] * (1 - a) + r * a;
        this.rgb[i + 1] = this.rgb[i + 1] * (1 - a) + g * a;
        this.rgb[i + 2] = this.rgb[i + 2] * (1 - a) + b * a;
    }

    public fillVerticalGradient(
        rTop: number,
        gTop: number,
        bTop: number,
        rMid: number,
        gMid: number,
        bMid: number,
        rBot: number,
        gBot: number,
        bBot: number
    ): void {
        for (let y = 0; y < this.hiH; y++) {
            const t = y / (this.hiH - 1);
            let r: number, g: number, b: number;
            if (t < 0.55) {
                const u = t / 0.55;
                r = rTop + (rMid - rTop) * u;
                g = gTop + (gMid - gTop) * u;
                b = bTop + (bMid - bTop) * u;
            }
            else {
                const u = (t - 0.55) / 0.45;
                r = rMid + (rBot - rMid) * u;
                g = gMid + (gBot - gMid) * u;
                b = bMid + (bBot - bMid) * u;
            }
            for (let x = 0; x < this.hiW; x++) {
                this.setPixel(x, y, r, g, b, 1);
            }
        }
    }

    public fillPolygon(points: Array<[number, number]>, r: number, g: number, b: number, alpha: number = 1): void {
        if (points.length < 3) {
            return;
        }
        let minY = this.hiH - 1;
        let maxY = 0;
        for (const [, py] of points) {
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
        }
        const y0 = Math.max(0, Math.floor(minY));
        const y1 = Math.min(this.hiH - 1, Math.ceil(maxY));
        for (let y = y0; y <= y1; y++) {
            const scanY = y + 0.5;
            const xs: number[] = [];
            for (let i = 0; i < points.length; i++) {
                const [x1, py1] = points[i];
                const [x2, py2] = points[(i + 1) % points.length];
                if ((py1 <= scanY && py2 > scanY) || (py2 <= scanY && py1 > scanY)) {
                    const t = (scanY - py1) / (py2 - py1);
                    xs.push(x1 + t * (x2 - x1));
                }
            }
            xs.sort((a, bVal) => a - bVal);
            for (let k = 0; k + 1 < xs.length; k += 2) {
                const xa = Math.max(0, Math.floor(xs[k]));
                const xb = Math.min(this.hiW - 1, Math.ceil(xs[k + 1]));
                for (let x = xa; x <= xb; x++) {
                    this.setPixel(x, y, r, g, b, alpha);
                }
            }
        }
    }

    public drawLine(
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        thickness: number,
        r: number,
        g: number,
        b: number,
        alpha: number = 1
    ): void {
        const dx = x1 - x0;
        const dy = y1 - y0;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 1.5));
        const rad = Math.max(0.5, thickness / 2);
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            this.fillCircle(x0 + dx * t, y0 + dy * t, rad, r, g, b, alpha);
        }
    }

    public fillCircle(
        cx: number,
        cy: number,
        radius: number,
        r: number,
        g: number,
        b: number,
        alpha: number = 1
    ): void {
        const xa = Math.max(0, Math.floor(cx - radius - 1));
        const xb = Math.min(this.hiW - 1, Math.ceil(cx + radius + 1));
        const ya = Math.max(0, Math.floor(cy - radius - 1));
        const yb = Math.min(this.hiH - 1, Math.ceil(cy + radius + 1));
        for (let y = ya; y <= yb; y++) {
            for (let x = xa; x <= xb; x++) {
                const d = Math.hypot(x - cx, y - cy);
                if (d <= radius) {
                    const edgeFade = d > radius - 0.8 ? Math.max(0, radius - d + 0.2) : 1;
                    this.setPixel(x, y, r, g, b, alpha * Math.min(1, edgeFade));
                }
            }
        }
    }

    /**
     * Adds classic Red Alert 2 cameo beveled border + bottom nameplate contrast vignette.
     */
    public applyRa2CameoFrame(): void {
        // Subtle bottom darkening for crisp Chinese nameplate readability
        for (let y = Math.floor(this.hiH * 0.72); y < this.hiH; y++) {
            const t = (y - this.hiH * 0.72) / (this.hiH * 0.28);
            for (let x = 0; x < this.hiW; x++) {
                this.setPixel(x, y, 6, 10, 18, 0.52 * t);
            }
        }
        // Classic 1px (3 hi-px) beveled metallic rim
        for (let x = 0; x < this.hiW; x++) {
            for (let s = 0; s < 3; s++) {
                this.setPixel(x, s, 210, 225, 245, 0.42);
                this.setPixel(x, this.hiH - 1 - s, 10, 14, 22, 0.65);
            }
        }
        for (let y = 0; y < this.hiH; y++) {
            for (let s = 0; s < 3; s++) {
                this.setPixel(s, y, 200, 215, 235, 0.38);
                this.setPixel(this.hiW - 1 - s, y, 10, 14, 22, 0.65);
            }
        }
    }

    public toShpVirtualFile(filename: string, cameoPalette?: Palette): VirtualFile {
        const bayer2x2 = [
            [-3, 1],
            [3, -1],
        ];
        const indexed = new Uint8Array(this.width * this.height);

        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                let rSum = 0;
                let gSum = 0;
                let bSum = 0;
                for (let sy = 0; sy < this.ss; sy++) {
                    for (let sx = 0; sx < this.ss; sx++) {
                        const hiIdx = ((y * this.ss + sy) * this.hiW + (x * this.ss + sx)) * 3;
                        rSum += this.rgb[hiIdx];
                        gSum += this.rgb[hiIdx + 1];
                        bSum += this.rgb[hiIdx + 2];
                    }
                }
                const inv = 1 / (this.ss * this.ss);
                const dither = bayer2x2[y & 1][x & 1] * 1.6;
                const r = clampByte(rSum * inv + dither);
                const g = clampByte(gSum * inv + dither);
                const b = clampByte(bSum * inv + dither);

                indexed[y * this.width + x] = findNearestPaletteIndex(r, g, b, cameoPalette);
            }
        }

        // Uncompressed 1-frame SHP: 8B file header + 24B frame header + 2880B pixels = 2912B
        const headerBytes = 8 + 24;
        const buffer = new ArrayBuffer(headerBytes + indexed.length);
        const stream = new DataStream(buffer);
        stream.dynamicSize = false;

        stream.writeInt16(0); // reserved = 0 (TS/RA2 standard SHP)
        stream.writeInt16(this.width);
        stream.writeInt16(this.height);
        stream.writeInt16(1); // numImages = 1

        // Frame 0 header (24 bytes)
        stream.writeInt16(0); // x
        stream.writeInt16(0); // y
        stream.writeInt16(this.width);
        stream.writeInt16(this.height);
        stream.writeUint8(0); // compressionType = 0 (uncompressed)
        stream.writeUint8(0);
        stream.writeUint8(0);
        stream.writeUint8(0);
        stream.writeInt32(0);
        stream.writeInt32(0);
        stream.writeInt32(headerBytes); // imageDataStartOffset = 32

        for (let i = 0; i < indexed.length; i++) {
            stream.writeUint8(indexed[i]);
        }

        stream.seek(0);
        return new VirtualFile(stream, filename.toLowerCase());
    }
}

function clampByte(v: number): number {
    return Math.max(0, Math.min(255, Math.round(v)));
}

function findNearestPaletteIndex(r: number, g: number, b: number, palette?: Palette): number {
    if (!palette || palette.colors.length < 16) {
        return 1;
    }
    let bestIdx = 1;
    let bestDist = Number.POSITIVE_INFINITY;
    const count = Math.min(256, palette.colors.length);
    // Start at index 1 because index 0 is transparent in SHP sprites
    for (let i = 1; i < count; i++) {
        const c = palette.colors[i];
        const dr = r - c.r;
        const dg = g - c.g;
        const db = b - c.b;
        // Perceptual redmean-weighted Euclidean distance
        const dist = dr * dr * 2.1 + dg * dg * 4.0 + db * db * 1.5;
        if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
            if (dist === 0) {
                break;
            }
        }
    }
    return bestIdx;
}

function writeFixedCString(stream: DataStream, str: string, length: number): void {
    for (let i = 0; i < length; i++) {
        const code = i < str.length ? str.charCodeAt(i) & 0x7f : 0;
        stream.writeUint8(i === length - 1 ? 0 : code);
    }
}
