import { CompositeDisposable } from '../util/disposable/CompositeDisposable';
export class CanvasMetrics {
    public x: number;
    public y: number;
    public width: number;
    public height: number;
    public displayWidth: number;
    public displayHeight: number;
    private canvas: HTMLCanvasElement;
    private window: Window;
    private disposables: CompositeDisposable;
    private updateCanvasBoxMetrics: () => void;
    constructor(canvas: HTMLCanvasElement, window: Window) {
        this.canvas = canvas;
        this.window = window;
        this.x = 0;
        this.y = 0;
        this.width = 0;
        this.height = 0;
        this.displayWidth = 0;
        this.displayHeight = 0;
        this.disposables = new CompositeDisposable();
        this.updateCanvasBoxMetrics = () => {
            const rect = this.canvas.getBoundingClientRect();
            this.x = rect.left + this.window.scrollX;
            this.y = rect.top + this.window.scrollY;
            const logicalWidth = Number(this.canvas.dataset.logicalWidth) || this.canvas.clientWidth || this.canvas.width;
            const logicalHeight = Number(this.canvas.dataset.logicalHeight) || this.canvas.clientHeight || this.canvas.height;
            this.width = logicalWidth;
            this.height = logicalHeight;
            this.displayWidth = rect.width || this.canvas.clientWidth || this.width;
            this.displayHeight = rect.height || this.canvas.clientHeight || this.height;
        };
    }
    init(): void {
        this.updateCanvasBoxMetrics();
        this.window.addEventListener('resize', this.updateCanvasBoxMetrics);
        this.window.visualViewport?.addEventListener('resize', this.updateCanvasBoxMetrics);
        this.disposables.add(() => this.window.removeEventListener('resize', this.updateCanvasBoxMetrics));
        this.disposables.add(() => this.window.visualViewport?.removeEventListener('resize', this.updateCanvasBoxMetrics));
        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(() => this.updateCanvasBoxMetrics());
            ro.observe(this.canvas);
            this.disposables.add(() => ro.disconnect());
        }
    }
    notifyViewportChange(): void {
        this.updateCanvasBoxMetrics();
    }
    toCanvasPosition(pageX: number, pageY: number): { x: number; y: number; } {
        return this.scaleDisplayPosition({
            x: pageX - this.x,
            y: pageY - this.y,
        });
    }
    toCanvasOffset(offsetX: number, offsetY: number): { x: number; y: number; } {
        return this.scaleDisplayPosition({ x: offsetX, y: offsetY });
    }
    scaleMovement(dx: number, dy: number): { x: number; y: number; } {
        return this.scaleDisplayPosition({ x: dx, y: dy });
    }
    private scaleDisplayPosition(position: { x: number; y: number; }): { x: number; y: number; } {
        const scaleX = this.displayWidth > 0 ? this.width / this.displayWidth : 1;
        const scaleY = this.displayHeight > 0 ? this.height / this.displayHeight : 1;
        return {
            x: position.x * scaleX,
            y: position.y * scaleY,
        };
    }
    dispose(): void {
        this.disposables.dispose();
    }
}
