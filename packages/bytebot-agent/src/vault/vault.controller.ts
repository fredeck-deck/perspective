import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  HttpStatus,
  HttpCode,
} from '@nestjs/common';
import { VaultService } from './vault.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { CreateCredentialDto } from './dto/create-credential.dto';
import { UpdateCredentialDto } from './dto/update-credential.dto';

@Controller('vault')
export class VaultController {
  constructor(private readonly vaultService: VaultService) {}

  // ==========================================
  // SERVICE ENDPOINTS
  // ==========================================

  @Post('services')
  @HttpCode(HttpStatus.CREATED)
  async createService(@Body() dto: CreateServiceDto) {
    return this.vaultService.createService(dto);
  }

  @Get('services')
  async findAllServices() {
    return this.vaultService.findAllServices();
  }

  @Get('services/:id')
  async findServiceById(@Param('id') id: string) {
    return this.vaultService.findServiceById(id);
  }

  @Put('services/:id')
  async updateService(@Param('id') id: string, @Body() dto: UpdateServiceDto) {
    return this.vaultService.updateService(id, dto);
  }

  @Delete('services/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteService(@Param('id') id: string) {
    await this.vaultService.deleteService(id);
  }

  // ==========================================
  // CREDENTIAL ENDPOINTS
  // ==========================================

  @Post('credentials')
  @HttpCode(HttpStatus.CREATED)
  async createCredential(@Body() dto: CreateCredentialDto) {
    return this.vaultService.createCredential(dto);
  }

  @Get('credentials/:id')
  async findCredentialById(@Param('id') id: string) {
    return this.vaultService.findCredentialById(id);
  }

  @Put('credentials/:id')
  async updateCredential(
    @Param('id') id: string,
    @Body() dto: UpdateCredentialDto,
  ) {
    return this.vaultService.updateCredential(id, dto);
  }

  @Delete('credentials/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteCredential(@Param('id') id: string) {
    await this.vaultService.deleteCredential(id);
  }

  // ==========================================
  // SPECIAL ENDPOINTS
  // ==========================================

  @Post('credentials/:id/use')
  async markCredentialUsed(@Param('id') id: string) {
    return this.vaultService.markCredentialUsed(id);
  }

  @Get('credentials/:id/otp')
  async generateOTP(@Param('id') id: string) {
    return this.vaultService.generateOTP(id);
  }

  @Get('attention')
  async getCredentialsNeedingAttention() {
    return this.vaultService.getCredentialsNeedingAttention();
  }
}
