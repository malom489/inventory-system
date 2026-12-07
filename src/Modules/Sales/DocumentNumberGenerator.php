<?php

declare(strict_types=1);

namespace App\Modules\Sales;

use PDO;

final class DocumentNumberGenerator
{
    public function __construct(
        private readonly PDO $pdo,
    ) {
    }

    /**
     * Generates the next document number.
     * MUST be called inside an active transaction.
     */
    public function next(int $tenantId, string $docType, string $prefix): string
    {
        // 1. Lock the sequence row for this tenant + doc type
        $st = $this->pdo->prepare(
            'SELECT next_no FROM doc_sequences 
             WHERE tenant_id = :tid AND doc_type = :type 
             FOR UPDATE'
        );
        $st->execute([':tid' => $tenantId, ':type' => $docType]);
        $row = $st->fetch();

        if ($row === false) {
            // If it doesn't exist, create it at 1
            $nextNo = 1;
            $insert = $this->pdo->prepare(
                'INSERT INTO doc_sequences (tenant_id, doc_type, prefix, next_no) 
                 VALUES (:tid, :type, :prefix, 2)'
            );
            $insert->execute([':tid' => $tenantId, ':type' => $docType, ':prefix' => $prefix]);
        } else {
            $nextNo = (int) $row['next_no'];
            // 2. Increment it
            $update = $this->pdo->prepare(
                'UPDATE doc_sequences SET next_no = next_no + 1 
                 WHERE tenant_id = :tid AND doc_type = :type'
            );
            $update->execute([':tid' => $tenantId, ':type' => $docType]);
        }

        // 3. Return the formatted string
        return sprintf('%s-%06d', $prefix, $nextNo);
    }
}
