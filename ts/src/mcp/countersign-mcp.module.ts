import { Module, type DynamicModule } from '@nestjs/common';
import { Countersign } from '../application/countersign.ts';
import { COUNTERSIGN_MCP_OPTIONS, type CountersignMcpOptions } from './approval.ts';
import { ConfirmTool } from './confirm.tool.ts';
import { CountersignedToolInterceptor } from './countersigned-tool.interceptor.ts';

export interface CountersignMcpModuleOptions extends CountersignMcpOptions {
  readonly countersign: Countersign;
}

/**
 * Adds the `confirm` tool to the application's MCP server (`McpModule` from `@nestjs/mcp`) and
 * provides the interceptor behind `@CountersignedTool()`. Import it next to `McpModule.forRoot()`.
 */
@Module({})
export class CountersignMcpModule {
  static forRoot({ countersign, ...options }: CountersignMcpModuleOptions): DynamicModule {
    return {
      module: CountersignMcpModule,
      global: true,
      providers: [
        { provide: COUNTERSIGN_MCP_OPTIONS, useValue: options },
        { provide: Countersign, useValue: countersign },
        CountersignedToolInterceptor,
        ConfirmTool,
      ],
      exports: [COUNTERSIGN_MCP_OPTIONS, Countersign, CountersignedToolInterceptor],
    };
  }
}
