package com.datalink.datasource;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DatasourceRepository extends JpaRepository<Datasource, Long> {
    List<Datasource> findByDeletedOrderByIdDesc(Integer deleted);
    Optional<Datasource> findByIdAndDeleted(Long id, Integer deleted);
}
