import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import {
  PluginManager,
  createDebugPlugin
} from '../../src/plugins/plugin-manager';
import { type DelayPlugin, type DelayInstance } from '../../src/types/index';

describe('Plugin Manager', () => {
  let pluginManager: PluginManager;
  let mockDelayInstance: DelayInstance;

  beforeEach(() => {
    pluginManager = new PluginManager();
    mockDelayInstance = {
      // Mock delay instance methods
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
      use: vi.fn()
    } as any;
  });

  describe('PluginManager', () => {
    it('should register a plugin', () => {
      const plugin: DelayPlugin = {
        name: 'test-plugin',
        version: '1.0.0'
      };

      pluginManager.register(plugin);

      expect(pluginManager.has('test-plugin')).toBe(true);
      expect(pluginManager.get('test-plugin')).toBe(plugin);
    });

    it('should throw error when registering plugin with existing name', () => {
      const plugin1: DelayPlugin = {
        name: 'duplicate-plugin',
        version: '1.0.0'
      };

      const plugin2: DelayPlugin = {
        name: 'duplicate-plugin',
        version: '2.0.0'
      };

      pluginManager.register(plugin1);

      expect(() => pluginManager.register(plugin2)).toThrow(
        'Plugin with name "duplicate-plugin" is already registered'
      );
    });

    it('should initialize plugin when delay instance is set', () => {
      const initSpy = vi.fn();
      const plugin: DelayPlugin = {
        name: 'test-plugin',
        version: '1.0.0',
        init: initSpy
      };

      pluginManager.setDelayInstance(mockDelayInstance);
      pluginManager.register(plugin);

      expect(initSpy).toHaveBeenCalledWith(mockDelayInstance);
    });

    it('should initialize plugin when delay instance is already set', () => {
      const initSpy = vi.fn();
      const plugin: DelayPlugin = {
        name: 'test-plugin',
        version: '1.0.0',
        init: initSpy
      };

      pluginManager.setDelayInstance(mockDelayInstance);
      pluginManager.register(plugin);

      expect(initSpy).toHaveBeenCalledWith(mockDelayInstance);
    });

    it('should unregister a plugin', () => {
      const destroySpy = vi.fn();
      const plugin: DelayPlugin = {
        name: 'test-plugin',
        version: '1.0.0',
        destroy: destroySpy
      };

      pluginManager.register(plugin);
      expect(pluginManager.has('test-plugin')).toBe(true);

      pluginManager.unregister('test-plugin');

      expect(pluginManager.has('test-plugin')).toBe(false);
      expect(destroySpy).toHaveBeenCalled();
    });

    it('should throw error when unregistering non-existent plugin', () => {
      expect(() => pluginManager.unregister('non-existent')).toThrow(
        'Plugin with name "non-existent" is not registered'
      );
    });

    it('should list all registered plugins', () => {
      const plugin1: DelayPlugin = { name: 'plugin1', version: '1.0.0' };
      const plugin2: DelayPlugin = { name: 'plugin2', version: '1.0.0' };

      pluginManager.register(plugin1);
      pluginManager.register(plugin2);

      const plugins = pluginManager.list();

      expect(plugins).toHaveLength(2);
      expect(plugins).toContain(plugin1);
      expect(plugins).toContain(plugin2);
    });

    it('should clear all plugins', () => {
      const destroySpy1 = vi.fn();
      const destroySpy2 = vi.fn();

      const plugin1: DelayPlugin = {
        name: 'plugin1',
        version: '1.0.0',
        destroy: destroySpy1
      };

      const plugin2: DelayPlugin = {
        name: 'plugin2',
        version: '1.0.0',
        destroy: destroySpy2
      };

      pluginManager.register(plugin1);
      pluginManager.register(plugin2);

      expect(pluginManager.list()).toHaveLength(2);

      pluginManager.clear();

      expect(pluginManager.list()).toHaveLength(0);
      expect(destroySpy1).toHaveBeenCalled();
      expect(destroySpy2).toHaveBeenCalled();
    });

    it('should handle destroy errors gracefully during clear', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const plugin: DelayPlugin = {
        name: 'error-plugin',
        version: '1.0.0',
        destroy: vi.fn(() => {
          throw new Error('Destroy error');
        })
      };

      pluginManager.register(plugin);
      
      expect(() => pluginManager.clear()).not.toThrow();
      expect(consoleSpy).toHaveBeenCalledWith(
        'Error destroying plugin error-plugin:',
        expect.any(Error)
      );

      consoleSpy.mockRestore();
    });

    it('should initialize all plugins', () => {
      const initSpy1 = vi.fn();
      const initSpy2 = vi.fn();

      const plugin1: DelayPlugin = {
        name: 'plugin1',
        version: '1.0.0',
        init: initSpy1
      };

      const plugin2: DelayPlugin = {
        name: 'plugin2',
        version: '1.0.0',
        init: initSpy2
      };

      pluginManager.register(plugin1);
      pluginManager.register(plugin2);
      pluginManager.setDelayInstance(mockDelayInstance);

      pluginManager.initializeAll();

      expect(initSpy1).toHaveBeenCalledWith(mockDelayInstance);
      expect(initSpy2).toHaveBeenCalledWith(mockDelayInstance);
    });

    it('should throw error when initializing without delay instance', () => {
      expect(() => pluginManager.initializeAll()).toThrow('Delay instance not set');
    });

    it('should handle initialization errors gracefully', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const plugin: DelayPlugin = {
        name: 'error-plugin',
        version: '1.0.0',
        init: vi.fn(() => {
          throw new Error('Init error');
        })
      };

      pluginManager.register(plugin);
      pluginManager.setDelayInstance(mockDelayInstance);

      expect(() => pluginManager.initializeAll()).not.toThrow();
      expect(consoleSpy).toHaveBeenCalledWith(
        'Error initializing plugin error-plugin:',
        expect.any(Error)
      );

      consoleSpy.mockRestore();
    });
  });

  describe('Built-in Plugins', () => {
    describe('createDebugPlugin', () => {
      let infoSpy: MockInstance;
      let logSpy: MockInstance;

      beforeEach(() => {
        infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      });

      afterEach(() => {
        infoSpy.mockRestore();
        logSpy.mockRestore();
      });

      it('should create a debug plugin with correct metadata', () => {
        const plugin = createDebugPlugin();

        expect(plugin.name).toBe('debug');
        expect(plugin.version).toBe('1.0.0');
        expect(plugin.init).toBeDefined();
        expect(plugin.destroy).toBeDefined();
      });

      it('should add debug functionality', () => {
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

      it('should log messages when debug mode is enabled', () => {
        const plugin = createDebugPlugin();

        plugin.init!(mockDelayInstance);

        const debug = (mockDelayInstance as any).debug;
        debug.log('info', 'Test message', { data: 'test' });

        expect(infoSpy).toHaveBeenCalledWith('[delay:info] Test message', { data: 'test' });
      });

      it('should log messages without data when debug mode is enabled', () => {
        const plugin = createDebugPlugin();

        plugin.init!(mockDelayInstance);

        const debug = (mockDelayInstance as any).debug;
        
        // Test logging without data parameter (covers line 163)
        debug.log('info', 'Test message without data');

        expect(infoSpy).toHaveBeenCalledWith('[delay:info] Test message without data');
      });

      it('should handle different log levels', () => {
        const plugin = createDebugPlugin();
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

        plugin.init!(mockDelayInstance);

        const debug = (mockDelayInstance as any).debug;
        
        // Test different log levels without data
        debug.log('warn', 'Warning message');
        debug.log('error', 'Error message');
        debug.log('debug', 'Debug message');

        expect(warnSpy).toHaveBeenCalledWith('[delay:warn] Warning message');
        expect(errorSpy).toHaveBeenCalledWith('[delay:error] Error message');
        expect(debugSpy).toHaveBeenCalledWith('[delay:debug] Debug message');

        warnSpy.mockRestore();
        errorSpy.mockRestore();
        debugSpy.mockRestore();
      });

      it('should not log when debug mode is disabled', () => {
        const plugin = createDebugPlugin();

        plugin.init!(mockDelayInstance);

        const debug = (mockDelayInstance as any).debug;
        debug.isDebugMode = false;
        debug.log('info', 'Test message');

        expect(infoSpy).not.toHaveBeenCalled();
      });

      it('should log destruction', () => {
        const plugin = createDebugPlugin();

        plugin.destroy!();

        expect(logSpy).toHaveBeenCalledWith('[delay] Debug plugin destroyed');
      });
    });
  });
});