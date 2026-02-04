import {
  Injectable,
  NotFoundException,
  Logger,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';
import { CreateCredentialDto } from './dto/create-credential.dto';
import { UpdateCredentialDto } from './dto/update-credential.dto';
import { VaultService as VaultServiceModel, Credential } from '@prisma/client';
import { encrypt, decrypt } from './vault.crypto';
import * as OTPAuth from 'otpauth';

@Injectable()
export class VaultService {
  private readonly logger = new Logger(VaultService.name);

  constructor(private readonly prisma: PrismaService) {
    this.logger.log('VaultService initialized');
  }

  // ==========================================
  // SERVICE CRUD OPERATIONS
  // ==========================================

  async createService(dto: CreateServiceDto): Promise<VaultServiceModel> {
    this.logger.log(`Creating vault service: ${dto.name}`);

    try {
      const service = await this.prisma.vaultService.create({
        data: {
          name: dto.name,
          icon: dto.icon,
          website: dto.website,
          notes: dto.notes,
          needsAttention: dto.needsAttention ?? false,
        },
      });

      this.logger.log(`Service created with ID: ${service.id}`);
      return service;
    } catch (error: any) {
      if (error.code === 'P2002') {
        throw new ConflictException(`Service "${dto.name}" already exists`);
      }
      throw error;
    }
  }

  async findAllServices(): Promise<
    (VaultServiceModel & { credentials: Credential[] })[]
  > {
    this.logger.log('Retrieving all vault services');

    const services = await this.prisma.vaultService.findMany({
      include: {
        credentials: {
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { name: 'asc' },
    });

    // Decrypt sensitive fields for each credential
    return services.map((service) => ({
      ...service,
      credentials: service.credentials.map((cred) =>
        this.decryptCredential(cred),
      ),
    }));
  }

  async findServiceById(
    id: string,
  ): Promise<VaultServiceModel & { credentials: Credential[] }> {
    this.logger.log(`Retrieving service by ID: ${id}`);

    const service = await this.prisma.vaultService.findUnique({
      where: { id },
      include: {
        credentials: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!service) {
      throw new NotFoundException(`Service with ID ${id} not found`);
    }

    return {
      ...service,
      credentials: service.credentials.map((cred) =>
        this.decryptCredential(cred),
      ),
    };
  }

  async updateService(
    id: string,
    dto: UpdateServiceDto,
  ): Promise<VaultServiceModel> {
    this.logger.log(`Updating service ID: ${id}`);

    await this.findServiceById(id);

    return this.prisma.vaultService.update({
      where: { id },
      data: dto,
    });
  }

  async deleteService(id: string): Promise<VaultServiceModel> {
    this.logger.log(`Deleting service ID: ${id}`);

    await this.findServiceById(id);

    return this.prisma.vaultService.delete({
      where: { id },
    });
  }

  // ==========================================
  // CREDENTIAL CRUD OPERATIONS
  // ==========================================

  async createCredential(dto: CreateCredentialDto): Promise<Credential> {
    this.logger.log(`Creating credential for service: ${dto.serviceId}`);

    // Verify service exists
    await this.findServiceById(dto.serviceId);

    // Encrypt sensitive fields
    const encryptedPassword = encrypt(dto.password);
    const encryptedOtpSecret = dto.otpSecret ? encrypt(dto.otpSecret) : null;

    const credential = await this.prisma.credential.create({
      data: {
        serviceId: dto.serviceId,
        name: dto.name,
        username: dto.username,
        password: encryptedPassword,
        otpSecret: encryptedOtpSecret,
        website: dto.website,
        notes: dto.notes,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        isActive: dto.isActive ?? true,
      },
    });

    this.logger.log(`Credential created with ID: ${credential.id}`);

    // Return decrypted version
    return this.decryptCredential(credential);
  }

  async findCredentialById(id: string): Promise<Credential> {
    this.logger.log(`Retrieving credential by ID: ${id}`);

    const credential = await this.prisma.credential.findUnique({
      where: { id },
    });

    if (!credential) {
      throw new NotFoundException(`Credential with ID ${id} not found`);
    }

    return this.decryptCredential(credential);
  }

  async updateCredential(
    id: string,
    dto: UpdateCredentialDto,
  ): Promise<Credential> {
    this.logger.log(`Updating credential ID: ${id}`);

    await this.findCredentialById(id);

    // Build update data, encrypting sensitive fields if provided
    const updateData: any = { ...dto };

    if (dto.password) {
      updateData.password = encrypt(dto.password);
    }
    if (dto.otpSecret) {
      updateData.otpSecret = encrypt(dto.otpSecret);
    }
    if (dto.expiresAt) {
      updateData.expiresAt = new Date(dto.expiresAt);
    }

    const credential = await this.prisma.credential.update({
      where: { id },
      data: updateData,
    });

    return this.decryptCredential(credential);
  }

  async deleteCredential(id: string): Promise<Credential> {
    this.logger.log(`Deleting credential ID: ${id}`);

    await this.findCredentialById(id);

    const credential = await this.prisma.credential.delete({
      where: { id },
    });

    return this.decryptCredential(credential);
  }

  // ==========================================
  // SPECIAL OPERATIONS
  // ==========================================

  /**
   * Mark credential as used (updates lastUsed timestamp)
   */
  async markCredentialUsed(id: string): Promise<Credential> {
    this.logger.log(`Marking credential ${id} as used`);

    const credential = await this.prisma.credential.update({
      where: { id },
      data: { lastUsed: new Date() },
    });

    return this.decryptCredential(credential);
  }

  /**
   * Generate current TOTP code for a credential
   */
  async generateOTP(id: string): Promise<{ code: string; remaining: number }> {
    this.logger.log(`Generating OTP for credential ${id}`);

    const credential = await this.findCredentialById(id);

    if (!credential.otpSecret) {
      throw new NotFoundException(`Credential ${id} has no OTP secret`);
    }

    const totp = new OTPAuth.TOTP({
      secret: OTPAuth.Secret.fromBase32(credential.otpSecret),
      digits: 6,
      period: 30,
    });

    const code = totp.generate();
    const remaining = 30 - (Math.floor(Date.now() / 1000) % 30);

    return { code, remaining };
  }

  /**
   * Get credentials that need attention (expired or expiring soon)
   */
  async getCredentialsNeedingAttention(): Promise<Credential[]> {
    const now = new Date();
    const thirtyDaysFromNow = new Date(
      now.getTime() + 30 * 24 * 60 * 60 * 1000,
    );

    const credentials = await this.prisma.credential.findMany({
      where: {
        OR: [
          { expiresAt: { lt: now } }, // Already expired
          { expiresAt: { lte: thirtyDaysFromNow } }, // Expiring within 30 days
        ],
        isActive: true,
      },
      include: {
        service: true,
      },
    });

    return credentials.map((cred) => this.decryptCredential(cred));
  }

  // ==========================================
  // HELPER METHODS
  // ==========================================

  private decryptCredential(credential: Credential): Credential {
    return {
      ...credential,
      password: decrypt(credential.password),
      otpSecret: credential.otpSecret ? decrypt(credential.otpSecret) : null,
    };
  }
}
