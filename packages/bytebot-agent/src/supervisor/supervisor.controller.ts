import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupervisorService } from './supervisor.service';

@Controller('supervisor')
export class SupervisorController {
  constructor(private readonly supervisorService: SupervisorService) {}

  /**
   * Get supervisor status and all instance info
   */
  @Get('status')
  getStatus() {
    return {
      enabled: this.supervisorService.isRunning(),
      instances: this.supervisorService.getInstancesStatus(),
      timestamp: new Date(),
    };
  }

  /**
   * Get all instances
   */
  @Get('instances')
  getInstances() {
    return {
      instances: this.supervisorService.getInstancesStatus(),
    };
  }

  /**
   * Get guidance history
   */
  @Get('guidance/history')
  getGuidanceHistory() {
    return {
      history: this.supervisorService.getGuidanceHistory(50),
    };
  }

  /**
   * Enable or disable supervisor
   */
  @Post('enabled')
  setEnabled(@Body() body: { enabled: boolean }) {
    this.supervisorService.setEnabled(body.enabled);
    return {
      success: true,
      enabled: body.enabled,
    };
  }

  /**
   * Manually request supervisor help for a task
   */
  @Post('help/:instanceId/:taskId')
  async requestHelp(
    @Param('instanceId') instanceId: string,
    @Param('taskId') taskId: string,
  ) {
    try {
      const guidance = await this.supervisorService.requestSupervisorHelp(
        parseInt(instanceId, 10),
        taskId,
      );

      return {
        success: true,
        instanceId: parseInt(instanceId, 10),
        taskId,
        guidance,
        timestamp: new Date(),
      };
    } catch (error) {
      throw new HttpException(
        {
          success: false,
          error: error.message,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
