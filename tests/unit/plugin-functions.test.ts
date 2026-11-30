import {
  createDebugPlugin
} from '../../src/plugins/plugin-manager';
import { DelayInstance } from '../../src/types/index';

describe('Plugin Functions', () => {
  let mockDelayInstance: DelayInstance;
  let consoleLogSpy: jest.SpyInstance;
  let consoleInfoSpy: jest.SpyInstance;
  let consoleWarnSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let consoleDebugSpy: jest.SpyInstance;

  beforeEach(() => {

    // Create spies
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleInfoSpy = jest.spyOn(console, 'info').mockImplementation();
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    consoleDebugSpy = jest.spyOn(console, 'debug').mockImplementation();

    // Create a mock delay function
    const mockDelayFunction = jest.fn().mockResolvedValue(undefined);
    
    // Create mock delay instance with all required methods
    mockDelayInstance = Object.assign(mockDelayFunction, {
      ms: jest.fn(),
      seconds: jest.fn(),
      minutes: jest.fn(),
      hours: jest.fn(),
      days: jest.fn(),
      for: jest.fn(),
      until: jest.fn(),
      while: jest.fn(),
      cancellable: jest.fn(),
      retry: jest.fn(),
      repeat: jest.fn(),
      random: jest.fn(),
      between: jest.fn(),
      precise: jest.fn(),
      batch: jest.fn(),
      race: jest.fn(),
      timeout: jest.fn(),
      minimum: jest.fn(),
      throttle: jest.fn(),
      debounce: jest.fn(),
      nextFrame: jest.fn(),
      idle: jest.fn(),
      use: jest.fn(),
      bind: jest.fn(() => mockDelayFunction)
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