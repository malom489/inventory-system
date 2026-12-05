<?php

declare(strict_types=1);

namespace Tests\Isolation;

use App\Core\SubdomainParser;
use PHPUnit\Framework\TestCase;

final class SubdomainParserTest extends TestCase
{
    /**
     * @dataProvider provideHosts
     */
    public function testParse(string $host, ?string $expected): void
    {
        self::assertSame($expected, SubdomainParser::parse($host));
    }

    /**
     * @return iterable<string, array{0: string, 1: ?string}>
     */
    public static function provideHosts(): iterable
    {
        yield 'localhost with port' => ['localhost:8000', null];
    }
}
