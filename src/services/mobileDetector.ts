/**
 * Mobile Device Detector & Performance Profiler
 * Dynamically adjusts frame rates, vision downsampling, and buffer sizes
 * to guarantee locked 60 FPS on any smartphone.
 */

export class MobileDetector {
  private _isMobile: boolean;
  private _isTouch: boolean;
  private _isLowPower: boolean;

  constructor() {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      this._isMobile = false;
      this._isTouch = false;
      this._isLowPower = false;
      return;
    }

    const ua = navigator.userAgent || '';
    const mobileRegex = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;
    const isMobileUA = mobileRegex.test(ua);
    const hasTouch = (navigator.maxTouchPoints || 0) > 1 || 'ontouchstart' in window;
    const isSmallScreen = window.innerWidth <= 820 || window.innerHeight <= 820;

    this._isMobile = isMobileUA || (hasTouch && isSmallScreen);
    this._isTouch = hasTouch;

    // Detect lower-end devices via hardware concurrency
    const cores = navigator.hardwareConcurrency || 4;
    this._isLowPower = this._isMobile || cores <= 4;
  }
