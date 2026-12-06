<?php

declare(strict_types=1);

namespace App\Modules\Catalog;

use App\Core\HttpException;

final class CategoryService
{
    public function __construct(
        private readonly CategoryRepository $categories,
    ) {
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function list(): array
    {
        return $this->categories->listAll();
    }

    /**
     * @return array<string, mixed>
     */
    public function create(string $name): array
    {
        $name = trim($name);
        if ($name === '') {
            throw new HttpException(422, 'Category name is required');
        }

        $id = $this->categories->create([
            'name' => $name,
            'is_active' => 1,
        ]);

        return $this->categories->findById($id) ?? throw new \RuntimeException('Created category not found');
    }
}
