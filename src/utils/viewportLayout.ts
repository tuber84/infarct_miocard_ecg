import { useEffect, useState } from 'react';

export interface ViewportLayout {
  width: number;
  height: number;
  isLowLandscape: boolean;
  isPortraitMobile: boolean;
  isCompactMobile: boolean;
}

function readViewportDimensions(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800 };
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

export function computeViewportLayout(width: number, height: number): ViewportLayout {
  const isLowLandscape = width > height && height <= 540;
  const isPortraitMobile = !isLowLandscape && width < 768;
  const isCompactMobile = isPortraitMobile || isLowLandscape;
  return {
    width,
    height,
    isLowLandscape,
    isPortraitMobile,
    isCompactMobile,
  };
}

/**
 * Отслеживает размеры и ориентацию окна для переключения между настольным,
 * портретным мобильным и низким альбомным режимами без размонтирования 3D-сцены.
 */
export function useViewportLayout(): ViewportLayout {
  const [layout, setLayout] = useState<ViewportLayout>(() => {
    const { width, height } = readViewportDimensions();
    return computeViewportLayout(width, height);
  });

  useEffect(() => {
    const update = () => {
      const { width, height } = readViewportDimensions();
      setLayout((prev) => {
        if (prev.width === width && prev.height === height) {
          return prev;
        }
        return computeViewportLayout(width, height);
      });
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return layout;
}
