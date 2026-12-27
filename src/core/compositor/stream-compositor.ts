import { t } from '../../i18n';
import { FrameTicker } from '../timing/frame-ticker';

export type StudioFormat = '16:9' | '9:16' | '1:1' | '4:5';
export type CameraShape = 'circle' | 'square' | 'vertical';
export type PositionPreset =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export const POSITION_PRESETS: Array<{ value: PositionPreset; label: string }> = [
  { value: 'top-left', label: t('Superior izquierda') },
  { value: 'top-center', label: t('Superior centro') },
  { value: 'top-right', label: t('Superior derecha') },
  { value: 'center-left', label: t('Centro izquierda') },
  { value: 'center-right', label: t('Centro derecha') },
  { value: 'bottom-left', label: t('Inferior izquierda') },
  { value: 'bottom-center', label: t('Inferior centro') },
  { value: 'bottom-right', label: t('Inferior derecha') },
];

type Point = { x: number; y: number };
type Rect = { x: number; y: number; width: number; height: number };
type CameraDisplayMode = 'pip' | 'full';
export type CameraBackgroundMode = 'none' | 'blur' | 'corporate' | 'solid';

export class StreamCompositor {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private screenVideo: HTMLVideoElement;
  private cameraVideo: HTMLVideoElement;
  private ticker: FrameTicker;
  private removePointerListeners: (() => void) | null = null;
  private format: StudioFormat = '16:9';
  private shape: CameraShape = 'circle';
  private mirrorCamera = true;
  private borderColor = '#22c55e';
  private positionPreset: PositionPreset = 'bottom-right';
  private cameraScale = 1;
  private cameraDisplayMode: CameraDisplayMode = 'pip';
  private cameraBackgroundMode: CameraBackgroundMode = 'none';
  private cameraBackgroundColor = '#0f172a';
  private previousCameraDisplayMode: CameraDisplayMode = 'pip';
  private dragging = false;
  private dragOffset: Point = { x: 0, y: 0 };
  private dragPoint: Point | null = null;
  private animatedCameraRect: Rect | null = null;
  private cameraAnimationStartedAt = 0;
  private animationFromRect: Rect | null = null;
  private animationToRect: Rect | null = null;
  private animationDurationMs = 220;
  private transitionBlend = 1;
  private baseWidth = 1280;
  private baseHeight = 720;

  /**
   * The compositor owns its canvas so that it survives React view changes
   * (studio <-> editor). Use `mount()` to show it inside a container.
   */
  constructor(canvas: HTMLCanvasElement = document.createElement('canvas'), fps = 30) {
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error(t('No fue posible crear el contexto 2D del canvas.'));
    }

    this.canvas = canvas;
    this.ctx = context;
    this.screenVideo = document.createElement('video');
    this.cameraVideo = document.createElement('video');

    this.screenVideo.muted = true;
    this.screenVideo.playsInline = true;
    this.cameraVideo.muted = true;
    this.cameraVideo.playsInline = true;

    this.setFormat(this.format);
    this.setupPointerEvents();
    this.ticker = new FrameTicker(() => this.draw(), fps);
    this.ticker.start();
  }

  getCanvas() {
    return this.canvas;
  }

  /** Appends the compositor canvas to `container` (moving it if already mounted elsewhere). */
  mount(container: HTMLElement, className?: string) {
    if (className) {
      this.canvas.className = className;
    }
    if (this.canvas.parentElement !== container) {
      container.appendChild(this.canvas);
    }
  }

  unmount() {
    this.canvas.remove();
  }

  setFormat(format: StudioFormat) {
    this.format = format;

    if (format === '16:9') {
      this.baseWidth = 1280;
      this.baseHeight = 720;
    } else if (format === '9:16') {
      this.baseWidth = 720;
      this.baseHeight = 1280;
    } else if (format === '4:5') {
      this.baseWidth = 1080;
      this.baseHeight = 1350;
    } else {
      this.baseWidth = 1080;
      this.baseHeight = 1080;
    }

    this.canvas.width = this.baseWidth;
    this.canvas.height = this.baseHeight;
    this.syncCameraTarget(true);
  }

  setScreenStream(stream: MediaStream | null) {
    this.screenVideo.srcObject = stream;
    if (stream) {
      void this.screenVideo.play().catch(() => undefined);
    }
  }

  setCameraStream(stream: MediaStream | null) {
    this.cameraVideo.srcObject = stream;
    if (stream) {
      void this.cameraVideo.play().catch(() => undefined);
    }
  }

  setCameraShape(shape: CameraShape) {
    this.shape = shape;
  }

  setMirror(mirror: boolean) {
    this.mirrorCamera = mirror;
  }

  setBorderColor(color: string) {
    this.borderColor = color;
  }

  setPositionPreset(position: PositionPreset) {
    this.positionPreset = position;
    this.dragPoint = this.getPresetOrigin(position);
    this.syncCameraTarget();
  }

  setCameraScale(scale: number) {
    this.cameraScale = Math.max(0.65, Math.min(3.4, scale));
    this.dragPoint = this.getPresetOrigin(this.positionPreset);
    this.syncCameraTarget();
  }

  setCameraDisplayMode(mode: CameraDisplayMode) {
    if (this.cameraDisplayMode === mode) {
      return;
    }

    this.previousCameraDisplayMode = this.cameraDisplayMode;
    this.cameraDisplayMode = mode;
    this.syncCameraTarget();
  }

  setCameraBackground(mode: CameraBackgroundMode, color = this.cameraBackgroundColor) {
    this.cameraBackgroundMode = mode;
    this.cameraBackgroundColor = color;
  }

  getStream(fps = 30) {
    return this.canvas.captureStream(fps);
  }

  dispose() {
    this.ticker.stop();
    this.removePointerListeners?.();
    this.removePointerListeners = null;
    this.canvas.remove();
    this.screenVideo.srcObject = null;
    this.cameraVideo.srcObject = null;
  }

  private getPadding() {
    return Math.max(24, Math.round(Math.min(this.baseWidth, this.baseHeight) * 0.03));
  }

  private getCameraRect() {
    const minSide = Math.min(this.baseWidth, this.baseHeight);
    const padding = this.getPadding();
    const maxWidth = this.baseWidth - padding * 2;
    const maxHeight = this.baseHeight - padding * 2;

    if (this.shape === 'vertical') {
      const targetWidth = Math.round(minSide * 0.2 * this.cameraScale);
      const width = Math.min(targetWidth, Math.round(Math.min(maxWidth, maxHeight / 1.55)));
      const height = Math.min(Math.round(width * 1.55), maxHeight);
      return { width, height };
    }

    const size = Math.min(Math.round(minSide * 0.24 * this.cameraScale), Math.min(maxWidth, maxHeight));
    return { width: size, height: size };
  }

  private getFullCameraRect(): Rect {
    return { x: 0, y: 0, width: this.baseWidth, height: this.baseHeight };
  }

  private getPresetOrigin(position: PositionPreset): Point {
    const padding = this.getPadding();
    const rect = this.getCameraRect();

    const xByPreset: Record<PositionPreset, number> = {
      'top-left': padding,
      'top-center': Math.round((this.baseWidth - rect.width) / 2),
      'top-right': this.baseWidth - rect.width - padding,
      'center-left': padding,
      'center-right': this.baseWidth - rect.width - padding,
      'bottom-left': padding,
      'bottom-center': Math.round((this.baseWidth - rect.width) / 2),
      'bottom-right': this.baseWidth - rect.width - padding,
    };

    const yByPreset: Record<PositionPreset, number> = {
      'top-left': padding,
      'top-center': padding,
      'top-right': padding,
      'center-left': Math.round((this.baseHeight - rect.height) / 2),
      'center-right': Math.round((this.baseHeight - rect.height) / 2),
      'bottom-left': this.baseHeight - rect.height - padding,
      'bottom-center': this.baseHeight - rect.height - padding,
      'bottom-right': this.baseHeight - rect.height - padding,
    };

    return { x: xByPreset[position], y: yByPreset[position] };
  }

  private getActiveOrigin() {
    return this.dragPoint ?? this.getPresetOrigin(this.positionPreset);
  }

  private getTargetCameraRect(): Rect {
    if (this.cameraDisplayMode === 'full') {
      return this.getFullCameraRect();
    }

    const size = this.getCameraRect();
    const origin = this.getActiveOrigin();
    return {
      x: origin.x,
      y: origin.y,
      width: size.width,
      height: size.height,
    };
  }

  private syncCameraTarget(immediate = false) {
    const target = this.getTargetCameraRect();
    const from = this.animatedCameraRect ?? target;

    this.animationFromRect = { ...from };
    this.animationToRect = { ...target };
    this.cameraAnimationStartedAt = performance.now();

    if (immediate) {
      this.animatedCameraRect = { ...target };
      this.animationFromRect = { ...target };
      this.animationToRect = { ...target };
      this.transitionBlend = 1;
    }
  }

  private easeOutCubic(progress: number) {
    return 1 - Math.pow(1 - progress, 3);
  }

  private updateAnimatedCameraRect() {
    if (!this.animationFromRect || !this.animationToRect) {
      this.animatedCameraRect = this.getTargetCameraRect();
      return;
    }

    const elapsed = performance.now() - this.cameraAnimationStartedAt;
    const progress = Math.min(1, elapsed / this.animationDurationMs);
    const eased = this.easeOutCubic(progress);

    this.animatedCameraRect = {
      x: this.animationFromRect.x + (this.animationToRect.x - this.animationFromRect.x) * eased,
      y: this.animationFromRect.y + (this.animationToRect.y - this.animationFromRect.y) * eased,
      width: this.animationFromRect.width + (this.animationToRect.width - this.animationFromRect.width) * eased,
      height: this.animationFromRect.height + (this.animationToRect.height - this.animationFromRect.height) * eased,
    };
    this.transitionBlend = eased;

    if (progress >= 1) {
      this.animationFromRect = { ...this.animationToRect };
      this.previousCameraDisplayMode = this.cameraDisplayMode;
      this.transitionBlend = 1;
    }
  }

  private getFullModeScale(mode: CameraDisplayMode) {
    if (mode !== 'full') {
      return 1;
    }

    if (this.previousCameraDisplayMode !== 'full' && this.cameraDisplayMode === 'full') {
      return 1 + 0.03 * this.transitionBlend;
    }

    if (this.previousCameraDisplayMode === 'full' && this.cameraDisplayMode !== 'full') {
      return 1.03 - 0.03 * this.transitionBlend;
    }

    return 1.03;
  }

  private setupPointerEvents() {
    const getCanvasPoint = (event: MouseEvent | TouchEvent): Point => {
      const rect = this.canvas.getBoundingClientRect();
      const source = 'touches' in event ? (event.touches[0] ?? event.changedTouches[0]) : event;
      // The canvas is shown with `object-fit: contain`, so account for letterboxing.
      const displayScale = Math.min(rect.width / this.canvas.width, rect.height / this.canvas.height) || 1;
      const contentWidth = this.canvas.width * displayScale;
      const contentHeight = this.canvas.height * displayScale;
      const offsetX = (rect.width - contentWidth) / 2;
      const offsetY = (rect.height - contentHeight) / 2;

      return {
        x: (source.clientX - rect.left - offsetX) / displayScale,
        y: (source.clientY - rect.top - offsetY) / displayScale,
      };
    };

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!this.cameraVideo.srcObject || this.cameraDisplayMode === 'full') {
        return;
      }

      const point = getCanvasPoint(event);
      const rect = this.getCurrentCameraRect();
      if (
        point.x < rect.x ||
        point.x > rect.x + rect.width ||
        point.y < rect.y ||
        point.y > rect.y + rect.height
      ) {
        return;
      }

      if (event.cancelable) {
        event.preventDefault();
      }

      this.dragging = true;
      this.dragOffset = { x: point.x - rect.x, y: point.y - rect.y };
      this.dragPoint = { x: rect.x, y: rect.y };
    };

    const onPointerMove = (event: MouseEvent | TouchEvent) => {
      if (!this.dragging) {
        return;
      }

      if (event.cancelable) {
        event.preventDefault();
      }

      const point = getCanvasPoint(event);
      const size = this.getCameraRect();
      const padding = this.getPadding();

      this.dragPoint = {
        x: Math.min(
          Math.max(point.x - this.dragOffset.x, padding),
          this.baseWidth - size.width - padding,
        ),
        y: Math.min(
          Math.max(point.y - this.dragOffset.y, padding),
          this.baseHeight - size.height - padding,
        ),
      };
      this.syncCameraTarget(true);
    };

    const onPointerUp = () => {
      if (!this.dragging || !this.dragPoint) {
        return;
      }

      this.dragging = false;
      this.positionPreset = this.getClosestPreset(this.dragPoint);
      this.dragPoint = this.getPresetOrigin(this.positionPreset);
      this.syncCameraTarget(true);
    };

    const canvas = this.canvas;
    canvas.addEventListener('mousedown', onPointerDown);
    canvas.addEventListener('touchstart', onPointerDown, { passive: false });
    window.addEventListener('mousemove', onPointerMove);
    window.addEventListener('touchmove', onPointerMove, { passive: false });
    window.addEventListener('mouseup', onPointerUp);
    window.addEventListener('touchend', onPointerUp);

    this.removePointerListeners = () => {
      canvas.removeEventListener('mousedown', onPointerDown);
      canvas.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('touchmove', onPointerMove);
      window.removeEventListener('mouseup', onPointerUp);
      window.removeEventListener('touchend', onPointerUp);
    };
  }

  private traceCameraShape(rect: Rect) {
    const radius = Math.min(rect.width, rect.height) / 2;
    this.ctx.beginPath();
    if (this.shape === 'circle') {
      this.ctx.arc(rect.x + rect.width / 2, rect.y + rect.height / 2, radius, 0, Math.PI * 2);
    } else if (this.shape === 'vertical') {
      this.ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 32);
    } else {
      this.ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 24);
    }
  }

  private getClosestPreset(point: Point) {
    let closest = POSITION_PRESETS[0].value;
    let smallestDistance = Number.POSITIVE_INFINITY;

    for (const preset of POSITION_PRESETS) {
      const origin = this.getPresetOrigin(preset.value);
      const dx = origin.x - point.x;
      const dy = origin.y - point.y;
      const distance = dx * dx + dy * dy;

      if (distance < smallestDistance) {
        smallestDistance = distance;
        closest = preset.value;
      }
    }

    return closest;
  }

  private getCurrentCameraRect(): Rect {
    return this.animatedCameraRect ?? this.getTargetCameraRect();
  }

  private drawEmptyState() {
    this.ctx.fillStyle = '#020617';
    this.ctx.fillRect(0, 0, this.baseWidth, this.baseHeight);

    const gradient = this.ctx.createLinearGradient(0, 0, this.baseWidth, this.baseHeight);
    gradient.addColorStop(0, 'rgba(56, 189, 248, 0.12)');
    gradient.addColorStop(1, 'rgba(34, 197, 94, 0.16)');
    this.ctx.fillStyle = gradient;
    this.ctx.fillRect(0, 0, this.baseWidth, this.baseHeight);

    this.ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    this.ctx.lineWidth = 2;
    this.ctx.strokeRect(24, 24, this.baseWidth - 48, this.baseHeight - 48);

    this.ctx.fillStyle = '#e2e8f0';
    this.ctx.textAlign = 'center';
    this.ctx.font = '600 34px Inter, sans-serif';
    this.ctx.fillText(t('Selecciona una pantalla para iniciar tu set'), this.baseWidth / 2, this.baseHeight / 2 - 14);
    this.ctx.font = '400 20px Inter, sans-serif';
    this.ctx.fillStyle = '#94a3b8';
    this.ctx.fillText(
      t('La composicion sera exactamente lo que termines exportando.'),
      this.baseWidth / 2,
      this.baseHeight / 2 + 28,
    );
  }

  private drawCover(video: HTMLVideoElement) {
    const videoWidth = video.videoWidth;
    const videoHeight = video.videoHeight;
    if (!videoWidth || !videoHeight) {
      return;
    }

    const scale = Math.max(this.baseWidth / videoWidth, this.baseHeight / videoHeight);
    const width = videoWidth * scale;
    const height = videoHeight * scale;
    const x = (this.baseWidth - width) / 2;
    const y = (this.baseHeight - height) / 2;

    this.ctx.drawImage(video, x, y, width, height);
  }

  private drawCameraFrame(rect: Rect, mode: CameraDisplayMode, alpha = 1) {
    if (!this.cameraVideo.srcObject || this.cameraVideo.readyState < 2 || alpha <= 0) {
      return;
    }

    const isFullCamera = mode === 'full' && rect.width >= this.baseWidth - 1 && rect.height >= this.baseHeight - 1;
    const fullModeScale = this.getFullModeScale(mode);

    if (isFullCamera && this.cameraBackgroundMode !== 'none') {
      this.drawCameraBackground();
      this.drawCameraPresenter(alpha);
      return;
    }

    if (!isFullCamera) {
      // Shadow must be painted before clipping, otherwise the clip removes it.
      this.ctx.save();
      this.ctx.globalAlpha = alpha;
      this.ctx.shadowColor = 'rgba(15, 23, 42, 0.45)';
      this.ctx.shadowBlur = 34;
      this.ctx.shadowOffsetY = 14;
      this.ctx.fillStyle = '#0f172a';
      this.traceCameraShape(rect);
      this.ctx.fill();
      this.ctx.restore();
    }

    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    if (!isFullCamera) {
      this.traceCameraShape(rect);
      this.ctx.clip();
    }

    const videoWidth = this.cameraVideo.videoWidth;
    const videoHeight = this.cameraVideo.videoHeight;
    const scale = Math.max(rect.width / videoWidth, rect.height / videoHeight);
    const width = videoWidth * scale * fullModeScale;
    const height = videoHeight * scale * fullModeScale;
    const drawX = rect.x + (rect.width - width) / 2;
    const drawY = rect.y + (rect.height - height) / 2;

    if (this.mirrorCamera) {
      this.ctx.translate(this.baseWidth, 0);
      this.ctx.scale(-1, 1);
      this.ctx.drawImage(this.cameraVideo, this.baseWidth - drawX - width, drawY, width, height);
    } else {
      this.ctx.drawImage(this.cameraVideo, drawX, drawY, width, height);
    }

    this.ctx.restore();

    if (!isFullCamera) {
      this.ctx.save();
      this.ctx.lineWidth = 6;
      this.ctx.strokeStyle = this.borderColor;
      this.ctx.globalAlpha = alpha;
      this.traceCameraShape(rect);
      this.ctx.stroke();
      this.ctx.restore();
    }
  }

  private drawCameraPresenter(alpha = 1) {
    const videoWidth = this.cameraVideo.videoWidth;
    const videoHeight = this.cameraVideo.videoHeight;
    if (!videoWidth || !videoHeight) {
      return;
    }

    const presenterHeight = Math.round(this.baseHeight * 0.88);
    const presenterWidth = Math.round(Math.min(this.baseWidth * 0.76, presenterHeight * (videoWidth / videoHeight)));
    const rect = {
      x: Math.round((this.baseWidth - presenterWidth) / 2),
      y: Math.round(this.baseHeight - presenterHeight),
      width: presenterWidth,
      height: presenterHeight,
    };
    const scale = Math.max(rect.width / videoWidth, rect.height / videoHeight);
    const width = videoWidth * scale;
    const height = videoHeight * scale;
    const drawX = rect.x + (rect.width - width) / 2;
    const drawY = rect.y + (rect.height - height) / 2;

    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.shadowColor = 'rgba(2, 6, 23, 0.42)';
    this.ctx.shadowBlur = 42;
    this.ctx.shadowOffsetY = 18;
    this.ctx.fillStyle = '#020617';
    this.ctx.beginPath();
    this.ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 42);
    this.ctx.fill();
    this.ctx.restore();

    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.beginPath();
    this.ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 42);
    this.ctx.clip();

    if (this.mirrorCamera) {
      this.ctx.translate(this.baseWidth, 0);
      this.ctx.scale(-1, 1);
      this.ctx.drawImage(this.cameraVideo, this.baseWidth - drawX - width, drawY, width, height);
    } else {
      this.ctx.drawImage(this.cameraVideo, drawX, drawY, width, height);
    }

    this.ctx.restore();

    this.ctx.save();
    this.ctx.lineWidth = 4;
    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    this.ctx.beginPath();
    this.ctx.roundRect(rect.x, rect.y, rect.width, rect.height, 42);
    this.ctx.stroke();
    this.ctx.restore();
  }

  private drawCameraBackground() {
    this.ctx.save();

    if (this.cameraBackgroundMode === 'blur' && this.cameraVideo.readyState >= 2) {
      this.ctx.filter = 'blur(24px) saturate(1.12) brightness(0.72)';
      this.drawCover(this.cameraVideo);
      this.ctx.filter = 'none';
      this.ctx.fillStyle = 'rgba(2, 6, 23, 0.32)';
      this.ctx.fillRect(0, 0, this.baseWidth, this.baseHeight);
      this.ctx.restore();
      return;
    }

    if (this.cameraBackgroundMode === 'corporate') {
      const gradient = this.ctx.createLinearGradient(0, 0, this.baseWidth, this.baseHeight);
      gradient.addColorStop(0, '#0f172a');
      gradient.addColorStop(0.5, '#063b4d');
      gradient.addColorStop(1, '#064e3b');
      this.ctx.fillStyle = gradient;
      this.ctx.fillRect(0, 0, this.baseWidth, this.baseHeight);
      this.ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
      for (let index = 0; index < 7; index += 1) {
        const x = (this.baseWidth / 6) * index - 80;
        this.ctx.fillRect(x, 0, 2, this.baseHeight);
      }
      this.ctx.restore();
      return;
    }

    this.ctx.fillStyle = this.cameraBackgroundColor;
    this.ctx.fillRect(0, 0, this.baseWidth, this.baseHeight);
    this.ctx.restore();
  }

  private drawCamera() {
    if (!this.cameraVideo.srcObject || this.cameraVideo.readyState < 2) {
      return;
    }

    const rect = this.getCurrentCameraRect();
    const isModeTransition = this.previousCameraDisplayMode !== this.cameraDisplayMode && this.transitionBlend < 1;

    if (isModeTransition && this.animationFromRect) {
      this.drawCameraFrame(this.animationFromRect, this.previousCameraDisplayMode, 1 - this.transitionBlend);
      this.drawCameraFrame(rect, this.cameraDisplayMode, this.transitionBlend);
      return;
    }

    this.drawCameraFrame(rect, this.cameraDisplayMode, 1);
  }

  private draw() {
    this.updateAnimatedCameraRect();

    if (this.screenVideo.srcObject && this.screenVideo.readyState >= 2) {
      this.drawCover(this.screenVideo);
    } else {
      this.drawEmptyState();
    }

    this.drawCamera();
  }
}
