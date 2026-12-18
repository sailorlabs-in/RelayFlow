import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Module,
  Post,
  Query,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsString,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/**
 * Test-only routes that exercise the shared HTTP pipeline (validation pipe,
 * response envelope, exception filter). The production API binds no DTOs and
 * throws only catalog errors, so these branches need a fixture to be reached.
 */
class AddressDto {
  @IsString()
  @MinLength(2)
  city!: string;
}

class FixtureDto {
  @IsEmail()
  email!: string;

  @IsInt()
  @Min(1)
  age!: number;

  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;
}

@Controller('__e2e')
class PipelineFixtureController {
  @Post('validate')
  validate(@Body() body: FixtureDto) {
    return { received: body, ageType: typeof body.age };
  }

  @Get('crash')
  crash(): never {
    throw new Error('secret database detail');
  }

  @Get('http-500')
  http500(): never {
    throw new HttpException('internal detail', HttpStatus.BAD_GATEWAY);
  }

  @Get('unavailable')
  unavailable(): never {
    throw new HttpException('down', HttpStatus.SERVICE_UNAVAILABLE);
  }

  @Get('teapot')
  teapot(): never {
    throw new HttpException({ message: ['first', 'second'] }, 418);
  }

  @Get('object-without-message')
  objectWithoutMessage(): never {
    throw new HttpException({ reason: 'nope' }, HttpStatus.CONFLICT);
  }

  @Get('too-many')
  tooMany(): never {
    throw new HttpException('raw throttler text', HttpStatus.TOO_MANY_REQUESTS);
  }

  /** Throws a body-parser shaped error (`type` + `status`). */
  @Get('parser-error')
  parserError(
    @Query('type') type: string,
    @Query('status') status: string,
  ): never {
    throw Object.assign(new Error('parser'), { type, status: Number(status) });
  }

  @Get('null')
  nothing() {
    return null;
  }

  /** Secret user columns at every depth, plus values redaction must keep. */
  @Get('secrets')
  secrets() {
    class Row {
      constructor(
        public id: string,
        public passwordHash: string,
      ) {}
    }
    const shared = { id: 'shared', resetPasswordToken: 'token' };
    return {
      passwordHash: 'top',
      user: new Row('row', 'hash'),
      list: [{ rememberedDevices: '[]', keep: 1 }, 'text', 7],
      shared: [shared, shared],
      bare: Object.assign(Object.create(null), { resetPasswordExpiresAt: 1 }),
      when: new Date('2026-01-02T03:04:05.000Z'),
      tags: new Set(['a']),
    };
  }
}

@Module({ controllers: [PipelineFixtureController] })
export class PipelineFixtureModule {}
