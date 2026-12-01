import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import {
  createDebugPlugin
} from '../../src/plugins/plugin-manager';
import { type DelayInstance } from '../../src/types/index';

describe('Plugin Functions', () => {
  let mockDelayInstance: DelayInstance;
  let consoleLogSpy: MockInstance;
  let consoleInfoSpy: MockInstance;
  let consoleWarnSpy: MockInstance;
  let consoleErrorSpy: MockInstance;
  let consoleDebugSpy: MockInstance;

  beforeEach(() => {

    // Create spies
    consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    consoleInfoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    consoleDebugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

    // Create a mock delay function
    const mockDelayFunction = vi.fn().mockResolvedValue(undefined);
    
    // Create mock delay instance with all required methods
    mockDelayInstance = Object.assign(mockDelayFunction, {
      ms: vi.fn(),
      seconds: vi.fn(),
      minutes: vi.fn(),
      hours: vi.fn(),
      days: vi.fn(),
      for: vi.fn(),
      until: vi.fn(),
      while: vi.fn(),
      cancellable: vi.fn(),
      retry: vi.fn(),
      repeat: vi.fn(),
      random: vi.fn(),
      between: vi.fn(),
      precise: vi.fn(),
      batch: vi.fn(),
      race: vi.fn(),
      timeout: vi.fn(),
      minimum: vi.fn(),
      throttle: vi.fn(),
      debounce: vi.fn(),
      nextFrame: vi.fn(),
      idle: vi.fn(),
      use: vi.fn(),
      bind: vi.fn(() => mockDelayFunction)
    }) as any;
  });

  afterEach(() => {
    // Restore console methods
    consoleLogSpy.mockRestore();
    consoleInfoSpy.mockRestore();
    consoleWarnSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    consoleDebugSpy.mockRestore();
  });

  describe('createDebugPlugin', () => {
    it('should create debug plugin with correct metadata', () => {
      const plugin = createDebugPlugin();
      
      expect(plugin.name).toBe('debug');
      expect(plugin.version).toBe('1.0.0');
      expect(plugin.init).toBeDefined();
      expect(plugin.destroy).toBeDefined();
    });

    it('should add debug functionality to delay instance', () => {
      const plugin = createDebugPlugin();
      
      plugin.init!(mockDelayInstance);
      
      const debug = (mockDelayInstance as any).debug;
      expect(debug).toBeDefined();
      expect(debug.isDebugMode).toBe(true);
      expect(debug.logLevel).toBe('info');
      expect(debug.setLogLevel).toBeDefined();
      expect(debug.log).toBeDefined();
    });

    it('should allow setting log level', () => {
      const plugin = createDebugPlugin();
      
      plugin.init!(mockDelayInstance);
      
      const debug = (mockDelayInstance as any).debug;
      debug.setLogLevel('error');
      
      expect(debug.logLevel).toBe('error');
    });

    it('should log messages with data when debug mode is enabled', () => {
      const plugin = createDebugPlugin();
      
      plugin.init!(mockDelayInstance);
      
      const debug = (mockDelayInstance as any).debug;
      debug.log('info', 'Test message', { data: 'test' });
      
      expect(consoleInfoSpy).toHaveBeenCalledWith('[delay:info] Test message', { data: 'test' });
    });

    it('should log messages without data when debug mode is enabled', () => {
      const plugin = createDebugPlugin();
      
      plugin.init!(mockDelayInstance);
      
      const debug = (mockDelayInstance as any).debug;
      debug.log('info', 'Test message without data');
      
      expect(consoleInfoSpy).toHaveBeenCalledWith('[delay:info] Test message without data');
    });

    it('should handle different log levels', () => {
      const plugin = createDebugPlugin();
      
      plugin.init!(mockDelayInstance);
      
      const debug = (mockDelayInstance as any).debug;
      
      debug.log('warn', 'Warning message');
      debug.log('error', 'Error message');
      debug.log('debug', 'Debug message');
      
      expect(consoleWarnSpy).toHaveBeenCalledWith('[delay:warn] Warning message');
      expect(consoleErrorSpy).toHaveBeenCalledWith('[delay:error] Error message');
      expect(consoleDebugSpy).toHaveBeenCalledWith('[delay:debug] Debug message');
    });

    it('should not log when debug mode is disabled', () => {
      const plugin = createDebugPlugin();
      
      plugin.init!(mockDelayInstance);
      
      const debug = (mockDelayInstance as any).debug;
      debug.isDebugMode = false;
      debug.log('info', 'Test message');
      
      expect(consoleInfoSpy).not.toHaveBeenCalled();
    });

    it('should log destroy message', () => {
      const plugin = createDebugPlugin();
      
      plugin.destroy!();
      
      expect(consoleLogSpy).toHaveBeenCalledWith('[delay] Debug plugin destroyed');
    });
  });
});