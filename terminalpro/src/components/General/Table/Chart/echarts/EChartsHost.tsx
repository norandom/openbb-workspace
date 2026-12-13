import type { CSSProperties } from "react";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
  type ChartImageOptions,
  type ChartLifecycle,
  type ChartRenderRequest,
  createChartLifecycle,
} from "./lifecycle";

import type { NavigatorCommand } from "./navigatorCommand";

export interface EChartsHostHandle {
  navigate(command: NavigatorCommand): void;
  exportImage(options?: ChartImageOptions, expectedRevision?: number): string;
}
export interface EChartsHostProps extends ChartRenderRequest {
  className?: string;
  style?: CSSProperties;
  onError?: (error: unknown) => void;
  onResize?: (size: { readonly width: number; readonly height: number }) => void;
}

/** Owns a renderer without exposing its instance or defining application menu semantics. */
export const EChartsHost = forwardRef<EChartsHostHandle, EChartsHostProps>(
  function EChartsHost(
    {
      options,
      revision,
      legendScope,
      legendPagination,
      projectLegendSelection,
      projectNavigationWindow,
      projectPointer,
      hierarchyHover,
      keyboardNavigation,
      onDatumSelect,
      className,
      style,
      onError,
      onResize,
    },
    ref,
  ) {
    const container = useRef<HTMLDivElement>(null);
    const owner = useRef<ChartLifecycle>();
    const latest = useRef({
      options,
      revision,
      legendScope,
      legendPagination,
      projectLegendSelection,
      projectNavigationWindow,
      projectPointer,
      hierarchyHover,
      keyboardNavigation,
      onDatumSelect,
      onError,
      onResize,
    });
    latest.current = {
      options,
      revision,
      legendScope,
      legendPagination,
      projectLegendSelection,
      projectNavigationWindow,
      projectPointer,
      hierarchyHover,
      keyboardNavigation,
      onDatumSelect,
      onError,
      onResize,
    };

    useImperativeHandle(
      ref,
      () => ({
        navigate: (command) => owner.current?.navigate(command),
        exportImage(imageOptions, expectedRevision = latest.current.revision) {
          if (!owner.current || expectedRevision !== latest.current.revision)
            throw new Error("Chart image is unavailable");
          return owner.current.exportImage(imageOptions, expectedRevision);
        },
      }),
      [],
    );

    useEffect(() => {
      if (!container.current) return;
      const lifecycle = createChartLifecycle(container.current);
      let active = true;
      const report = (error: unknown) => {
        if (latest.current.onError) latest.current.onError(error);
        else throw error;
      };
      const notifySize = () => {
        const width = container.current?.clientWidth ?? 0;
        const height = container.current?.clientHeight ?? 0;
        if (
          Number.isFinite(width) &&
          Number.isFinite(height) &&
          width > 0 &&
          height > 0
        )
          latest.current.onResize?.({ width, height });
      };
      const observer = new ResizeObserver(() => {
        if (!active) return;
        try {
          lifecycle.resize();
          notifySize();
        } catch (error) {
          report(error);
        }
      });
      const cleanup = () => {
        if (!active) return;
        active = false;
        if (owner.current === lifecycle) owner.current = undefined;
        observer.disconnect();
        lifecycle.dispose();
      };
      owner.current = lifecycle;
      try {
        lifecycle.mount(latest.current);
        observer.observe(container.current);
        notifySize();
      } catch (error) {
        cleanup();
        report(error);
      }
      return cleanup;
    }, []);

    useEffect(() => {
      if (!owner.current) return;
      try {
        owner.current.update({
          options,
          revision,
          legendScope,
          legendPagination,
          projectLegendSelection,
          projectNavigationWindow,
          projectPointer,
          hierarchyHover,
          keyboardNavigation,
          onDatumSelect,
          onError,
        });
      } catch (error) {
        if (latest.current.onError) latest.current.onError(error);
        else throw error;
      }
    }, [
      options,
      revision,
      legendScope,
      legendPagination,
      projectLegendSelection,
      projectNavigationWindow,
      projectPointer,
      hierarchyHover,
      keyboardNavigation,
      onDatumSelect,
      onError,
    ]);

    return <div ref={container} className={className} style={style} />;
  },
);
