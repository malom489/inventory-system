<?php

declare(strict_types=1);

namespace App\Modules\Catalog;

use App\Core\HttpException;
use App\Core\IdGenerator;

final class ProductService
{
    public function __construct(
        private readonly ProductRepository $products,
    ) {
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function list(): array
    {
        return $this->products->listAll();
    }

    /**
     * @return array<string, mixed>
     */
    public function create(
        string $sku,
        string $name,
        string $unit,
        string $salePrice
    ): array {
        $sku = trim($sku);
        $name = trim($name);

        if ($sku === '' || $name === '') {
            throw new HttpException(422, 'SKU and Name are required');
        }

        if ($this->products->findBySku($sku) !== null) {
            throw new HttpException(409, "A product with SKU '{$sku}' already exists");
        }

        // Validate decimal format loosely for now
        if (!is_numeric($salePrice)) {
            throw new HttpException(422, 'Sale price must be a number');
        }

        $publicId = IdGenerator::publicId();

        $id = $this->products->create([
            'public_id'  => $publicId,
            'sku'        => $sku,
            'name'       => $name,
            'unit'       => $unit,
            'sale_price' => $salePrice,
            'is_active'  => 1,
        ]);

        return $this->products->findByPublicId($publicId) ?? throw new \RuntimeException('Created product not found');
    }

    /**
     * @param array<string, mixed> $data
     * @return array<string, mixed>
     */
    public function update(string $publicId, int $version, array $data): array
    {
        $product = $this->products->findByPublicId($publicId);
        if ($product === null) {
            throw new HttpException(404, 'Product not found');
        }

        // Only allow updating specific fields to prevent mass assignment
        $allowed = ['name', 'sale_price', 'is_active'];
        $updateData = array_intersect_key($data, array_flip($allowed));

        if (empty($updateData)) {
            throw new HttpException(422, 'No valid fields provided for update');
        }

        $success = $this->products->updateWithVersion($publicId, $version, $updateData);

        if (!$success) {
            throw new HttpException(409, 'Conflict: Product was updated by someone else. Please reload and try again.');
        }

        return $this->products->findByPublicId($publicId) ?? throw new \RuntimeException('Updated product not found');
    }
}
