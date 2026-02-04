import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { SupervisorService, InstanceInfo, SupervisorGuidance } from './supervisor.service';
import { Cron, CronExpression } from '@nestjs/schedule';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
  namespace: 'supervisor',
})
export class SupervisorGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(SupervisorGateway.name);

  constructor(private readonly supervisorService: SupervisorService) {}

  afterInit() {
    this.logger.log('Supervisor WebSocket Gateway initialized');
  }

  handleConnection(client: Socket) {
    this.logger.log(`Client connected: ${client.id}`);
    // Send current state to newly connected client
    this.sendCurrentState(client);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  /**
   * Send current supervisor state to a client
   */
  private sendCurrentState(client: Socket) {
    const instances = this.supervisorService.getInstancesStatus();
    const history = this.supervisorService.getGuidanceHistory(10);

    client.emit('supervisor_state', {
      enabled: this.supervisorService.isRunning(),
      instances,
      recentGuidance: history,
      timestamp: new Date(),
    });
  }

  /**
   * Broadcast instance status updates
   */
  @Cron(CronExpression.EVERY_10_SECONDS)
  broadcastStatus() {
    if (!this.server) return;

    const instances = this.supervisorService.getInstancesStatus();
    this.server.emit('instances_status', {
      instances,
      timestamp: new Date(),
    });
  }

  /**
   * Emit when guidance is provided
   */
  emitGuidanceProvided(guidance: SupervisorGuidance) {
    if (!this.server) return;

    this.server.emit('guidance_provided', {
      ...guidance,
      timestamp: new Date(),
    });
  }

  /**
   * Emit when an instance status changes
   */
  emitInstanceStatusChange(instance: InstanceInfo) {
    if (!this.server) return;

    this.server.emit('instance_status_change', {
      instance,
      timestamp: new Date(),
    });
  }

  /**
   * Handle request for current status
   */
  @SubscribeMessage('get_status')
  handleGetStatus(client: Socket) {
    this.sendCurrentState(client);
  }

  /**
   * Handle request to enable/disable supervisor
   */
  @SubscribeMessage('set_enabled')
  handleSetEnabled(client: Socket, payload: { enabled: boolean }) {
    this.supervisorService.setEnabled(payload.enabled);
    this.server.emit('supervisor_enabled_change', {
      enabled: payload.enabled,
      timestamp: new Date(),
    });
  }

  /**
   * Handle manual help request
   */
  @SubscribeMessage('request_help')
  async handleRequestHelp(
    client: Socket,
    payload: { instanceId: number; taskId: string },
  ) {
    try {
      const guidance = await this.supervisorService.requestSupervisorHelp(
        payload.instanceId,
        payload.taskId,
      );

      client.emit('help_response', {
        success: true,
        instanceId: payload.instanceId,
        taskId: payload.taskId,
        guidance,
        timestamp: new Date(),
      });
    } catch (error) {
      client.emit('help_response', {
        success: false,
        instanceId: payload.instanceId,
        taskId: payload.taskId,
        error: error.message,
        timestamp: new Date(),
      });
    }
  }
}
